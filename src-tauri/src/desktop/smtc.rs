use crate::audio::engine::{AudioEngine, PlaybackStateSnapshot};
use std::sync::mpsc::{self, Sender};
use std::sync::Arc;
use std::thread;

enum SmtcCmd {
    Update(PlaybackStateSnapshot),
    Shutdown,
}

/// Integrates Cadence with Windows 10/11 System Media Transport Controls (SMTC)
/// for Lock Screen, Quick Settings, and Volume OSD media cards.
pub struct SmtcController {
    tx: Sender<SmtcCmd>,
}

impl SmtcController {
    pub fn new(hwnd_raw: isize, engine: Arc<AudioEngine>) -> Self {
        let (tx, rx) = mpsc::channel::<SmtcCmd>();

        #[cfg(windows)]
        {
            thread::Builder::new()
                .name("cadence-smtc".into())
                .spawn(move || {
                    if let Err(e) = win_smtc::run_loop(hwnd_raw, engine, rx) {
                        log::warn!("Windows SMTC unavailable: {e}");
                    }
                })
                .ok();
        }

        #[cfg(not(windows))]
        {
            let _ = (hwnd_raw, engine, rx);
        }

        Self { tx }
    }

    pub fn update(&self, snap: &PlaybackStateSnapshot) {
        let _ = self.tx.send(SmtcCmd::Update(snap.clone()));
    }
}

impl Drop for SmtcController {
    fn drop(&mut self) {
        let _ = self.tx.send(SmtcCmd::Shutdown);
    }
}

#[cfg(windows)]
mod win_smtc {
    use super::SmtcCmd;
    use crate::audio::engine::AudioEngine;
    use std::sync::mpsc::Receiver;
    use std::sync::Arc;
    use windows::core::{HSTRING, Ref};
    use windows::Foundation::TypedEventHandler;
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
    };
    use windows::Storage::StorageFile;
    use windows::Storage::Streams::RandomAccessStreamReference;
    use windows::Win32::Foundation::{HWND, RPC_E_CHANGED_MODE};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

    pub fn run_loop(
        hwnd_raw: isize,
        engine: Arc<AudioEngine>,
        rx: Receiver<SmtcCmd>,
    ) -> Result<(), String> {
        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            if hr.is_err() && hr != RPC_E_CHANGED_MODE {
                return Err(format!("CoInitializeEx failed: {hr:?}"));
            }
        }

        let interop: ISystemMediaTransportControlsInterop = windows::core::factory::<
            SystemMediaTransportControls,
            ISystemMediaTransportControlsInterop,
        >()
        .map_err(|e| format!("SMTC interop factory failed: {e}"))?;

        let smtc: SystemMediaTransportControls = unsafe {
            interop
                .GetForWindow(HWND(hwnd_raw as *mut core::ffi::c_void))
                .map_err(|e| format!("GetForWindow failed: {e}"))?
        };

        let _ = smtc.SetIsEnabled(true);
        let _ = smtc.SetIsPlayEnabled(true);
        let _ = smtc.SetIsPauseEnabled(true);
        let _ = smtc.SetIsNextEnabled(true);
        let _ = smtc.SetIsPreviousEnabled(true);
        let _ = smtc.SetIsStopEnabled(true);

        let eng_handler = engine.clone();
        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(
            move |_sender: Ref<SystemMediaTransportControls>,
                  args: Ref<SystemMediaTransportControlsButtonPressedEventArgs>| {
                if let Some(a) = args.as_ref() {
                    if let Ok(btn) = a.Button() {
                        match btn {
                            SystemMediaTransportControlsButton::Play => eng_handler.resume(),
                            SystemMediaTransportControlsButton::Pause => eng_handler.pause(),
                            SystemMediaTransportControlsButton::Next => eng_handler.next_track(),
                            SystemMediaTransportControlsButton::Previous => {
                                eng_handler.previous_track()
                            }
                            SystemMediaTransportControlsButton::Stop => eng_handler.stop(),
                            _ => {}
                        }
                    }
                }
                Ok(())
            },
        );

        let token = smtc.ButtonPressed(&handler).ok();
        let mut last_art_path: Option<String> = None;

        while let Ok(cmd) = rx.recv() {
            match cmd {
                SmtcCmd::Shutdown => break,
                SmtcCmd::Update(snap) => {
                    let status = match snap.status.as_str() {
                        "playing" => MediaPlaybackStatus::Playing,
                        "paused" => MediaPlaybackStatus::Paused,
                        _ => MediaPlaybackStatus::Stopped,
                    };
                    let _ = smtc.SetPlaybackStatus(status);

                    if let Ok(updater) = smtc.DisplayUpdater() {
                        let _ = updater.SetType(MediaPlaybackType::Music);
                        if let Some(song) = &snap.current_song {
                            if let Ok(props) = updater.MusicProperties() {
                                let _ = props.SetTitle(&HSTRING::from(&song.title));
                                let _ = props.SetArtist(&HSTRING::from(&song.artist));
                                let _ = props.SetAlbumTitle(&HSTRING::from(&song.album));
                            }
                            if song.artwork_path != last_art_path {
                                last_art_path = song.artwork_path.clone();
                                if let Some(art) = &song.artwork_path {
                                    let hpath = HSTRING::from(art);
                                    if let Ok(op) = StorageFile::GetFileFromPathAsync(&hpath) {
                                        if let Ok(file) = op.join() {
                                            if let Ok(stream_ref) =
                                                RandomAccessStreamReference::CreateFromFile(&file)
                                            {
                                                let _ = updater.SetThumbnail(&stream_ref);
                                            }
                                        }
                                    }
                                } else {
                                    let _ = updater.SetThumbnail(None);
                                }
                            }
                        } else {
                            if last_art_path.is_some() {
                                last_art_path = None;
                                let _ = updater.SetThumbnail(None);
                            }
                            if let Ok(props) = updater.MusicProperties() {
                                let _ = props.SetTitle(&HSTRING::from("Cadence"));
                                let _ = props.SetArtist(&HSTRING::from("No track loaded"));
                                let _ = props.SetAlbumTitle(&HSTRING::from(""));
                            }
                        }
                        let _ = updater.Update();
                    }
                }
            }
        }

        if let Some(tok) = token {
            let _ = smtc.RemoveButtonPressed(tok);
        }
        Ok(())
    }
}
