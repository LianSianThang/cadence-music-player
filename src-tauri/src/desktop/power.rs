use parking_lot::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread::{self, JoinHandle};

enum PowerCmd {
    Acquire,
    Release,
    Shutdown,
}

/// Manages Windows Power Requests + persistent thread execution state (including Away Mode)
/// so idle sleep is prevented during active playback while allowing the display to turn off.
pub struct SleepInhibitor {
    enabled: AtomicBool,
    active: AtomicBool,
    tx: Sender<PowerCmd>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl SleepInhibitor {
    pub fn new(enabled: bool) -> Self {
        let (tx, rx) = mpsc::channel::<PowerCmd>();

        #[cfg(windows)]
        let worker = thread::Builder::new()
            .name("cadence-power".into())
            .spawn(move || {
                win_power::run_loop(rx);
            })
            .ok();

        #[cfg(target_os = "macos")]
        let worker = thread::Builder::new()
            .name("cadence-power".into())
            .spawn(move || {
                mac_power::run_loop(rx);
            })
            .ok();

        #[cfg(not(any(windows, target_os = "macos")))]
        let worker = {
            let _ = rx;
            None
        };

        Self {
            enabled: AtomicBool::new(enabled),
            active: AtomicBool::new(false),
            tx,
            worker: Mutex::new(worker),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, enabled: bool, is_playing: bool) {
        self.enabled.store(enabled, Ordering::SeqCst);
        self.on_playback_state(is_playing);
    }

    pub fn on_playback_state(&self, is_playing: bool) {
        let should_hold = self.enabled.load(Ordering::Relaxed) && is_playing;
        let prev = self.active.swap(should_hold, Ordering::SeqCst);
        if prev == should_hold {
            return;
        }
        if should_hold {
            let _ = self.tx.send(PowerCmd::Acquire);
        } else {
            let _ = self.tx.send(PowerCmd::Release);
        }
    }
}

impl Drop for SleepInhibitor {
    fn drop(&mut self) {
        self.active.store(false, Ordering::SeqCst);
        let _ = self.tx.send(PowerCmd::Shutdown);
        if let Some(h) = self.worker.lock().take() {
            let _ = h.join();
        }
    }
}

#[cfg(windows)]
mod win_power {
    use super::PowerCmd;
    use std::sync::mpsc::Receiver;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Power::{
        PowerClearRequest, PowerCreateRequest, PowerRequestAwayModeRequired,
        PowerRequestExecutionRequired, PowerRequestSystemRequired, PowerSetRequest,
        SetThreadExecutionState, ES_AWAYMODE_REQUIRED, ES_CONTINUOUS, ES_SYSTEM_REQUIRED,
    };
    use windows::Win32::System::Threading::{
        POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0,
    };

    fn create_request() -> Option<HANDLE> {
        let mut reason_utf16: Vec<u16> = "Cadence is playing local audio"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();

        let ctx = REASON_CONTEXT {
            Version: 0,
            Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
            Reason: REASON_CONTEXT_0 {
                SimpleReasonString: PWSTR(reason_utf16.as_mut_ptr()),
            },
        };

        match unsafe { PowerCreateRequest(&ctx) } {
            Ok(h) => Some(h),
            Err(e) => {
                log::warn!("PowerCreateRequest failed: {e}");
                None
            }
        }
    }

    fn acquire(handle: Option<HANDLE>) {
        unsafe {
            if let Some(h) = handle {
                let _ = PowerSetRequest(h, PowerRequestSystemRequired);
                let _ = PowerSetRequest(h, PowerRequestExecutionRequired);
                let _ = PowerSetRequest(h, PowerRequestAwayModeRequired);
            }
            SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED);
        }
    }

    fn release(handle: Option<HANDLE>) {
        unsafe {
            if let Some(h) = handle {
                let _ = PowerClearRequest(h, PowerRequestSystemRequired);
                let _ = PowerClearRequest(h, PowerRequestExecutionRequired);
                let _ = PowerClearRequest(h, PowerRequestAwayModeRequired);
            }
            SetThreadExecutionState(ES_CONTINUOUS);
        }
    }

    pub fn run_loop(rx: Receiver<PowerCmd>) {
        let handle = create_request();
        let mut holding = false;

        while let Ok(cmd) = rx.recv() {
            match cmd {
                PowerCmd::Acquire => {
                    if !holding {
                        acquire(handle);
                        holding = true;
                    }
                }
                PowerCmd::Release => {
                    if holding {
                        release(handle);
                        holding = false;
                    }
                }
                PowerCmd::Shutdown => {
                    if holding {
                        release(handle);
                    }
                    break;
                }
            }
        }

        if let Some(h) = handle {
            unsafe {
                let _ = CloseHandle(h);
            }
        }
    }
}

#[cfg(target_os = "macos")]
mod mac_power {
    use super::PowerCmd;
    use std::process::{Child, Command, Stdio};
    use std::sync::mpsc::Receiver;

    pub fn run_loop(rx: Receiver<PowerCmd>) {
        let mut child: Option<Child> = None;
        let pid = std::process::id().to_string();

        while let Ok(cmd) = rx.recv() {
            match cmd {
                PowerCmd::Acquire => {
                    if child.is_none() {
                        child = Command::new("/usr/bin/caffeinate")
                            .args(["-i", "-w", &pid])
                            .stdin(Stdio::null())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .spawn()
                            .ok();
                    }
                }
                PowerCmd::Release => {
                    if let Some(mut c) = child.take() {
                        let _ = c.kill();
                        let _ = c.wait();
                    }
                }
                PowerCmd::Shutdown => {
                    if let Some(mut c) = child.take() {
                        let _ = c.kill();
                        let _ = c.wait();
                    }
                    break;
                }
            }
        }
    }
}
