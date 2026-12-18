use crate::audio::decoder::AudioDecoder;
use crate::audio::eq::{compute_response_curve, EqSettings, EqualizerDsp};
use crate::audio::resampler::StereoResampler;
use crate::audio::visualizer::{SpectrumAnalyzer, VisualizerFrame, VisualizerTap};
use crate::db::models::Song;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use parking_lot::Mutex;
use ringbuf::traits::{Consumer, Observer, Producer, Split};
use ringbuf::{HeapCons, HeapProd, HeapRb};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStateSnapshot {
    pub status: String, // "stopped" | "playing" | "paused"
    pub current_song: Option<Song>,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub volume: f32,
    pub muted: bool,
    pub shuffle: bool,
    pub repeat_mode: String, // "off" | "all" | "one"
    pub queue: Vec<Song>,
    pub queue_index: Option<usize>,
    pub play_order: Vec<usize>,
    pub order_pos: Option<usize>,
    pub output_device: Option<String>,
    pub gapless: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqStatePayload {
    pub settings: EqSettings,
    pub response_curve: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SleepTimerState {
    pub mode: String, // "off" | "minutes" | "songs"
    pub active: bool,
    pub remaining_secs: u64,
    pub remaining_songs: u32,
    pub target_value: u32,
    pub triggered: bool,
    pub triggered_reason: Option<String>,
}

#[derive(Debug, Clone)]
pub enum EngineEvent {
    StateChanged(PlaybackStateSnapshot),
    PositionTick { position_ms: u64, duration_ms: u64 },
    Visualizer(VisualizerFrame),
    SongStarted { song: Song },
    TrackError { song_id: i64, message: String },
    SleepTimerChanged(SleepTimerState),
}

enum DecodeCommand {
    LoadTrack {
        song: Song,
        start_ms: u64,
        next_gapless_song: Option<Song>,
        generation: u64,
    },
    UpdateNextGapless(Option<Song>),
    Stop,
    Shutdown,
}

enum AudioControlMsg {
    SetEq(EqSettings),
    FlushBuffer,
}

enum StreamSupervisorCmd {
    SwitchDevice {
        device_name: Option<String>,
        reply: Sender<Result<u32, String>>,
    },
    Shutdown,
}

struct SharedEngineCounters {
    is_playing: AtomicBool,
    volume_bits: AtomicU32,
    muted: AtomicBool,
    device_sample_rate: AtomicU32,
    current_generation: AtomicU64,
    frames_played_in_track: AtomicU64,
    track_base_ms: AtomicU64,
    track_duration_ms: AtomicU64,
    /// Total frames pushed into ringbuf for the current track before gapless transition; u64::MAX = none.
    transition_at_pushed_frame: AtomicU64,
    frames_consumed_since_load: AtomicU64,
    decoder_eof: AtomicBool,
    declick_samples_remaining: AtomicU32,
    declick_total_samples: AtomicU32,
}

impl SharedEngineCounters {
    fn new(sample_rate: u32, volume: f32, muted: bool) -> Self {
        Self {
            is_playing: AtomicBool::new(false),
            volume_bits: AtomicU32::new(volume.clamp(0.0, 1.0).to_bits()),
            muted: AtomicBool::new(muted),
            device_sample_rate: AtomicU32::new(sample_rate),
            current_generation: AtomicU64::new(0),
            frames_played_in_track: AtomicU64::new(0),
            track_base_ms: AtomicU64::new(0),
            track_duration_ms: AtomicU64::new(0),
            transition_at_pushed_frame: AtomicU64::new(u64::MAX),
            frames_consumed_since_load: AtomicU64::new(0),
            decoder_eof: AtomicBool::new(false),
            declick_samples_remaining: AtomicU32::new(0),
            declick_total_samples: AtomicU32::new((sample_rate / 40).max(1)), // ~25ms ramp
        }
    }

    fn trigger_declick(&self) {
        let sr = self.device_sample_rate.load(Ordering::Relaxed).max(1);
        let total = (sr / 40).max(1); // 25ms smooth ramp
        self.declick_total_samples.store(total, Ordering::Relaxed);
        self.declick_samples_remaining.store(total, Ordering::Relaxed);
    }

    fn current_position_ms(&self) -> u64 {
        let sr = self.device_sample_rate.load(Ordering::Relaxed).max(1) as u64;
        let frames = self.frames_played_in_track.load(Ordering::Relaxed);
        let base = self.track_base_ms.load(Ordering::Relaxed);
        let pos = base + (frames * 1000) / sr;
        let dur = self.track_duration_ms.load(Ordering::Relaxed);
        if dur > 0 {
            pos.min(dur)
        } else {
            pos
        }
    }
}

struct InnerState {
    status: String,
    queue: Vec<Song>,
    play_order: Vec<usize>,
    order_pos: Option<usize>,
    shuffle: bool,
    repeat_mode: String,
    volume: f32,
    muted: bool,
    gapless: bool,
    output_device: Option<String>,
    eq: EqSettings,
    visualizer_enabled: bool,
    last_position_ms: u64,
    last_duration_ms: u64,
    sleep_mode: String,
    sleep_active: bool,
    sleep_deadline: Option<Instant>,
    sleep_remaining_songs: u32,
    sleep_target_value: u32,
    sleep_triggered: bool,
    sleep_triggered_reason: Option<String>,
}

impl InnerState {
    fn sleep_timer_state(&self) -> SleepTimerState {
        let remaining_secs = if self.sleep_active && self.sleep_mode == "minutes" {
            self.sleep_deadline
                .map(|d| d.saturating_duration_since(Instant::now()).as_secs())
                .unwrap_or(0)
        } else {
            0
        };
        SleepTimerState {
            mode: self.sleep_mode.clone(),
            active: self.sleep_active,
            remaining_secs,
            remaining_songs: if self.sleep_active && self.sleep_mode == "songs" {
                self.sleep_remaining_songs
            } else {
                0
            },
            target_value: self.sleep_target_value,
            triggered: self.sleep_triggered,
            triggered_reason: self.sleep_triggered_reason.clone(),
        }
    }

    fn current_queue_index(&self) -> Option<usize> {
        self.order_pos.and_then(|pos| self.play_order.get(pos).copied())
    }

    fn current_song(&self) -> Option<Song> {
        self.current_queue_index()
            .and_then(|idx| self.queue.get(idx).cloned())
    }

    fn peek_next_song(&self) -> Option<Song> {
        if self.sleep_active && self.sleep_mode == "songs" && self.sleep_remaining_songs <= 1 {
            return None;
        }
        if self.queue.is_empty() {
            return None;
        }
        let pos = self.order_pos?;
        if self.repeat_mode == "one" {
            return self.current_song();
        }
        if pos + 1 < self.play_order.len() {
            let idx = self.play_order[pos + 1];
            return self.queue.get(idx).cloned();
        }
        if self.repeat_mode == "all" && !self.play_order.is_empty() {
            let idx = self.play_order[0];
            return self.queue.get(idx).cloned();
        }
        None
    }

    fn rebuild_play_order(&mut self, keep_queue_idx: Option<usize>) {
        let len = self.queue.len();
        if len == 0 {
            self.play_order.clear();
            self.order_pos = None;
            return;
        }
        let mut order: Vec<usize> = (0..len).collect();
        if self.shuffle {
            // Simple Fisher-Yates using system nanos PRNG
            let mut seed = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(0x9E37_79B9_7F4A_7C15);
            for i in (1..order.len()).rev() {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                let j = (seed as usize) % (i + 1);
                order.swap(i, j);
            }
            if let Some(cur) = keep_queue_idx {
                if let Some(pos) = order.iter().position(|&x| x == cur) {
                    order.swap(0, pos);
                }
                self.order_pos = Some(0);
            } else {
                self.order_pos = Some(0);
            }
        } else if let Some(cur) = keep_queue_idx {
            self.order_pos = order.iter().position(|&x| x == cur);
        } else {
            self.order_pos = Some(0);
        }
        self.play_order = order;
    }

    fn snapshot(&self, pos_ms: u64, dur_ms: u64) -> PlaybackStateSnapshot {
        let current_song = self.current_song();
        let effective_dur = if dur_ms > 0 {
            dur_ms
        } else {
            current_song
                .as_ref()
                .map(|s| s.duration_ms.max(0) as u64)
                .unwrap_or(0)
        };
        PlaybackStateSnapshot {
            status: self.status.clone(),
            current_song,
            position_ms: pos_ms.min(effective_dur.max(pos_ms)),
            duration_ms: effective_dur,
            volume: self.volume,
            muted: self.muted,
            shuffle: self.shuffle,
            repeat_mode: self.repeat_mode.clone(),
            queue: self.queue.clone(),
            queue_index: self.current_queue_index(),
            play_order: self.play_order.clone(),
            order_pos: self.order_pos,
            output_device: self.output_device.clone(),
            gapless: self.gapless,
        }
    }
}

pub struct AudioEngine {
    inner: Arc<Mutex<InnerState>>,
    counters: Arc<SharedEngineCounters>,
    visualizer_tap: Arc<VisualizerTap>,
    decode_tx: Sender<DecodeCommand>,
    audio_ctrl_tx: Sender<AudioControlMsg>,
    supervisor_tx: Sender<StreamSupervisorCmd>,
    event_cb: Arc<dyn Fn(EngineEvent) + Send + Sync>,
    shutdown: Arc<AtomicBool>,
    threads: Mutex<Vec<thread::JoinHandle<()>>>,
}

impl AudioEngine {
    pub fn new<F>(
        initial_volume: f32,
        initial_muted: bool,
        initial_device: Option<String>,
        initial_gapless: bool,
        initial_eq: EqSettings,
        event_cb: F,
    ) -> Self
    where
        F: Fn(EngineEvent) + Send + Sync + 'static,
    {
        Self::init_internal(
            initial_volume,
            initial_muted,
            initial_device,
            initial_gapless,
            initial_eq,
            true,
            event_cb,
        )
    }

    #[doc(hidden)]
    pub fn new_headless_for_test<F>(
        initial_volume: f32,
        initial_muted: bool,
        initial_gapless: bool,
        initial_eq: EqSettings,
        event_cb: F,
    ) -> Self
    where
        F: Fn(EngineEvent) + Send + Sync + 'static,
    {
        Self::init_internal(
            initial_volume,
            initial_muted,
            None,
            initial_gapless,
            initial_eq,
            false,
            event_cb,
        )
    }

    fn init_internal<F>(
        initial_volume: f32,
        initial_muted: bool,
        initial_device: Option<String>,
        initial_gapless: bool,
        initial_eq: EqSettings,
        open_audio_device: bool,
        event_cb: F,
    ) -> Self
    where
        F: Fn(EngineEvent) + Send + Sync + 'static,
    {
        let event_cb: Arc<dyn Fn(EngineEvent) + Send + Sync> = Arc::new(event_cb);
        let counters = Arc::new(SharedEngineCounters::new(48000, initial_volume, initial_muted));
        let visualizer_tap = VisualizerTap::new();
        let shutdown = Arc::new(AtomicBool::new(false));

        let rb = HeapRb::<f32>::new(192_000);
        let (prod, cons) = rb.split();
        let shared_cons = Arc::new(Mutex::new(cons));

        let (audio_ctrl_tx, audio_ctrl_rx) = mpsc::channel::<AudioControlMsg>();
        let shared_ctrl_rx = Arc::new(Mutex::new(audio_ctrl_rx));
        let (supervisor_tx, supervisor_rx) = mpsc::channel::<StreamSupervisorCmd>();

        let mut spawned_threads = Vec::with_capacity(3);

        // Audio stream supervisor thread
        {
            let counters_s = counters.clone();
            let tap_s = visualizer_tap.clone();
            let cons_s = shared_cons.clone();
            let ctrl_rx_s = shared_ctrl_rx.clone();
            let initial_dev = initial_device.clone();
            let dsp_state = Arc::new(Mutex::new(EqualizerDsp::new(48000.0, initial_eq.clone())));

            let h = thread::Builder::new()
                .name("cadence-audio-supervisor".into())
                .spawn(move || {
                    let mut current_stream: Option<Stream> = None;
                    if open_audio_device {
                        if let Ok((stream, sr)) = build_cpal_stream(
                            initial_dev.as_deref(),
                            counters_s.clone(),
                            tap_s.clone(),
                            cons_s.clone(),
                            ctrl_rx_s.clone(),
                            dsp_state.clone(),
                        ) {
                            counters_s.device_sample_rate.store(sr, Ordering::Relaxed);
                            let _ = stream.play();
                            current_stream = Some(stream);
                        }
                    }

                    while let Ok(cmd) = supervisor_rx.recv() {
                        match cmd {
                            StreamSupervisorCmd::SwitchDevice { device_name, reply } => {
                                drop(current_stream.take());
                                match build_cpal_stream(
                                    device_name.as_deref(),
                                    counters_s.clone(),
                                    tap_s.clone(),
                                    cons_s.clone(),
                                    ctrl_rx_s.clone(),
                                    dsp_state.clone(),
                                ) {
                                    Ok((stream, sr)) => {
                                        counters_s.device_sample_rate.store(sr, Ordering::Relaxed);
                                        let _ = stream.play();
                                        current_stream = Some(stream);
                                        let _ = reply.send(Ok(sr));
                                    }
                                    Err(e) => {
                                        let _ = reply.send(Err(e));
                                    }
                                }
                            }
                            StreamSupervisorCmd::Shutdown => {
                                drop(current_stream.take());
                                break;
                            }
                        }
                    }
                })
                .expect("failed to spawn audio supervisor");
            spawned_threads.push(h);
        }

        let inner = Arc::new(Mutex::new(InnerState {
            status: "stopped".to_string(),
            queue: Vec::new(),
            play_order: Vec::new(),
            order_pos: None,
            shuffle: false,
            repeat_mode: "off".to_string(),
            volume: initial_volume.clamp(0.0, 1.0),
            muted: initial_muted,
            gapless: initial_gapless,
            output_device: initial_device,
            eq: initial_eq,
            visualizer_enabled: false,
            last_position_ms: 0,
            last_duration_ms: 0,
            sleep_mode: "off".to_string(),
            sleep_active: false,
            sleep_deadline: None,
            sleep_remaining_songs: 0,
            sleep_target_value: 0,
            sleep_triggered: false,
            sleep_triggered_reason: None,
        }));

        let (decode_tx, decode_rx) = mpsc::channel::<DecodeCommand>();
        let (gapless_adv_tx, gapless_adv_rx) = mpsc::channel::<u64>();

        // Decoder thread
        {
            let counters_d = counters.clone();
            let event_cb_d = event_cb.clone();
            let h = thread::Builder::new()
                .name("cadence-decoder".into())
                .spawn(move || {
                    decoder_thread_loop(
                        decode_rx,
                        prod,
                        counters_d,
                        event_cb_d,
                        gapless_adv_tx,
                    );
                })
                .expect("failed to spawn decoder thread");
            spawned_threads.push(h);
        }

        // Monitor thread: position ticks, track completion / gapless advance, and visualizer FFT
        {
            let inner_m = inner.clone();
            let counters_m = counters.clone();
            let tap_m = visualizer_tap.clone();
            let decode_tx_m = decode_tx.clone();
            let ctrl_tx_m = audio_ctrl_tx.clone();
            let event_cb_m = event_cb.clone();
            let shutdown_m = shutdown.clone();

            let h = thread::Builder::new()
                .name("cadence-monitor".into())
                .spawn(move || {
                    let mut analyzer = SpectrumAnalyzer::new();
                    let mut last_pos_emit = Instant::now();
                    let mut last_vis_emit = Instant::now();
                    let mut last_sleep_emit = Instant::now();

                    while !shutdown_m.load(Ordering::Relaxed) {
                        thread::sleep(Duration::from_millis(30));

                        // Check minute-based Sleep Mode timer
                        let sleep_action = {
                            let mut guard = inner_m.lock();
                            if guard.sleep_active && guard.sleep_mode == "minutes" {
                                let expired = guard
                                    .sleep_deadline
                                    .map(|d| Instant::now() >= d)
                                    .unwrap_or(true);
                                if expired {
                                    let mins = guard.sleep_target_value;
                                    guard.sleep_active = false;
                                    guard.sleep_mode = "off".to_string();
                                    guard.sleep_deadline = None;
                                    guard.sleep_triggered = true;
                                    guard.sleep_triggered_reason = Some(format!(
                                        "Sleep mode triggered — paused after {} min",
                                        mins
                                    ));
                                    if guard.status == "playing" {
                                        let pos = counters_m.current_position_ms();
                                        counters_m.is_playing.store(false, Ordering::SeqCst);
                                        guard.status = "paused".to_string();
                                        guard.last_position_ms = pos;
                                    }
                                    let dur = counters_m.track_duration_ms.load(Ordering::Relaxed);
                                    Some((
                                        Some(guard.snapshot(guard.last_position_ms, dur)),
                                        guard.sleep_timer_state(),
                                    ))
                                } else if last_sleep_emit.elapsed() >= Duration::from_secs(1) {
                                    last_sleep_emit = Instant::now();
                                    Some((None, guard.sleep_timer_state()))
                                } else {
                                    None
                                }
                            } else {
                                None
                            }
                        };

                        if let Some((snap_opt, sleep_state)) = sleep_action {
                            if let Some(snap) = snap_opt {
                                (event_cb_m)(EngineEvent::StateChanged(snap));
                            }
                            (event_cb_m)(EngineEvent::SleepTimerChanged(sleep_state));
                        }

                        // Handle gapless transition signals from audio callback
                        while let Ok(gen) = gapless_adv_rx.try_recv() {
                            if gen == counters_m.current_generation.load(Ordering::Relaxed) {
                                handle_track_finished(
                                    &inner_m,
                                    &counters_m,
                                    &decode_tx_m,
                                    &ctrl_tx_m,
                                    &event_cb_m,
                                    true,
                                );
                            }
                        }

                        let playing = counters_m.is_playing.load(Ordering::Relaxed);
                        if !playing {
                            continue;
                        }

                        // Check natural EOF (non-gapless or end of queue)
                        if counters_m.decoder_eof.load(Ordering::Relaxed)
                            && counters_m.transition_at_pushed_frame.load(Ordering::Relaxed)
                                == u64::MAX
                        {
                            // Wait until remaining ringbuf drains (via position >= duration or ~50ms grace)
                            let pos = counters_m.current_position_ms();
                            let dur = counters_m.track_duration_ms.load(Ordering::Relaxed);
                            if dur == 0 || pos + 60 >= dur {
                                counters_m.decoder_eof.store(false, Ordering::Relaxed);
                                handle_track_finished(
                                    &inner_m,
                                    &counters_m,
                                    &decode_tx_m,
                                    &ctrl_tx_m,
                                    &event_cb_m,
                                    false,
                                );
                                continue;
                            }
                        }

                        if last_pos_emit.elapsed() >= Duration::from_millis(140) {
                            last_pos_emit = Instant::now();
                            let pos = counters_m.current_position_ms();
                            let dur = counters_m.track_duration_ms.load(Ordering::Relaxed);
                            {
                                let mut guard = inner_m.lock();
                                guard.last_position_ms = pos;
                                if dur > 0 {
                                    guard.last_duration_ms = dur;
                                }
                            }
                            (event_cb_m)(EngineEvent::PositionTick {
                                position_ms: pos,
                                duration_ms: dur,
                            });
                        }

                        if tap_m.is_enabled() && last_vis_emit.elapsed() >= Duration::from_millis(33) {
                            last_vis_emit = Instant::now();
                            let sr = counters_m.device_sample_rate.load(Ordering::Relaxed);
                            let frame = analyzer.compute_frame(&tap_m, sr);
                            (event_cb_m)(EngineEvent::Visualizer(frame));
                        }
                    }
                })
                .expect("failed to spawn monitor thread");
            spawned_threads.push(h);
        }

        Self {
            inner,
            counters,
            visualizer_tap,
            decode_tx,
            audio_ctrl_tx,
            supervisor_tx,
            event_cb,
            shutdown,
            threads: Mutex::new(spawned_threads),
        }
    }

    pub fn list_output_devices() -> Vec<OutputDeviceInfo> {
        let host = cpal::default_host();
        let default_name = host
            .default_output_device()
            .and_then(|d| d.name().ok());
        let mut out = Vec::new();
        if let Ok(devices) = host.output_devices() {
            for dev in devices {
                if let Ok(name) = dev.name() {
                    let is_default = default_name.as_deref() == Some(name.as_str());
                    out.push(OutputDeviceInfo {
                        id: name.clone(),
                        name,
                        is_default,
                    });
                }
            }
        }
        out
    }

    pub fn set_output_device(&self, device_name: Option<String>) -> Result<(), String> {
        let (tx, rx) = mpsc::channel();
        self.supervisor_tx
            .send(StreamSupervisorCmd::SwitchDevice {
                device_name: device_name.clone(),
                reply: tx,
            })
            .map_err(|_| "Audio supervisor unavailable".to_string())?;
        rx.recv()
            .map_err(|_| "Audio supervisor dropped reply".to_string())??;

        let snap = {
            let mut guard = self.inner.lock();
            guard.output_device = device_name;
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(pos, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
        Ok(())
    }

    pub fn get_snapshot(&self) -> PlaybackStateSnapshot {
        let guard = self.inner.lock();
        let pos = if guard.status == "playing" {
            self.counters.current_position_ms()
        } else {
            guard.last_position_ms
        };
        let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
        guard.snapshot(pos, dur)
    }

    pub fn restore_session(
        &self,
        queue: Vec<Song>,
        current_song_id: Option<i64>,
        position_ms: u64,
        shuffle: bool,
        repeat_mode: String,
    ) {
        if queue.is_empty() {
            return;
        }
        let target_idx = current_song_id
            .and_then(|id| queue.iter().position(|s| s.id == id))
            .unwrap_or(0);
        let snap = {
            let mut guard = self.inner.lock();
            guard.queue = queue;
            guard.shuffle = shuffle;
            guard.repeat_mode = repeat_mode;
            guard.rebuild_play_order(Some(target_idx));
            guard.status = "paused".to_string();
            let dur = guard
                .current_song()
                .map(|s| s.duration_ms.max(0) as u64)
                .unwrap_or(0);
            guard.last_position_ms = position_ms.min(dur);
            guard.last_duration_ms = dur;
            self.counters.track_base_ms.store(guard.last_position_ms, Ordering::Relaxed);
            self.counters.track_duration_ms.store(dur, Ordering::Relaxed);
            guard.snapshot(guard.last_position_ms, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn play_queue(&self, songs: Vec<Song>, start_index: usize) -> Result<(), String> {
        let playable: Vec<Song> = songs
            .into_iter()
            .filter(|s| s.status == "ok")
            .collect();
        if playable.is_empty() {
            return Err("No playable audio tracks in selection.".to_string());
        }
        let clamped_idx = start_index.min(playable.len() - 1);
        let (song, next_gapless) = {
            let mut guard = self.inner.lock();
            guard.queue = playable;
            guard.rebuild_play_order(Some(clamped_idx));
            guard.status = "playing".to_string();
            guard.last_position_ms = 0;
            let song = guard.current_song().ok_or("Empty queue")?;
            let next = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            (song, next)
        };
        self.start_track_decode(song, 0, next_gapless);
        Ok(())
    }

    pub fn play_song(&self, song: Song) -> Result<(), String> {
        self.play_queue(vec![song], 0)
    }

    pub fn jump_to_order_pos(&self, order_pos: usize) -> Result<(), String> {
        let (song, next_gapless) = {
            let mut guard = self.inner.lock();
            if order_pos >= guard.play_order.len() {
                return Err("Queue position out of range.".to_string());
            }
            guard.order_pos = Some(order_pos);
            guard.status = "playing".to_string();
            guard.last_position_ms = 0;
            let song = guard.current_song().ok_or("Song not found in queue")?;
            let next = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            (song, next)
        };
        self.start_track_decode(song, 0, next_gapless);
        Ok(())
    }

    fn start_track_decode(&self, song: Song, start_ms: u64, next_gapless_song: Option<Song>) {
        let gen = self.counters.current_generation.fetch_add(1, Ordering::SeqCst) + 1;
        self.counters.is_playing.store(false, Ordering::SeqCst);
        let _ = self.audio_ctrl_tx.send(AudioControlMsg::FlushBuffer);
        self.counters.frames_played_in_track.store(0, Ordering::SeqCst);
        self.counters.frames_consumed_since_load.store(0, Ordering::SeqCst);
        self.counters.track_base_ms.store(start_ms, Ordering::SeqCst);
        self.counters
            .track_duration_ms
            .store(song.duration_ms.max(0) as u64, Ordering::SeqCst);
        self.counters
            .transition_at_pushed_frame
            .store(u64::MAX, Ordering::SeqCst);
        self.counters.decoder_eof.store(false, Ordering::SeqCst);
        self.counters.trigger_declick();

        let _ = self.decode_tx.send(DecodeCommand::LoadTrack {
            song: song.clone(),
            start_ms,
            next_gapless_song,
            generation: gen,
        });

        self.counters.is_playing.store(true, Ordering::SeqCst);

        let (snap, cleared_sleep) = {
            let mut guard = self.inner.lock();
            guard.status = "playing".to_string();
            guard.last_position_ms = start_ms;
            guard.last_duration_ms = song.duration_ms.max(0) as u64;
            let cleared = if guard.sleep_triggered {
                guard.sleep_triggered = false;
                guard.sleep_triggered_reason = None;
                Some(guard.sleep_timer_state())
            } else {
                None
            };
            (guard.snapshot(start_ms, guard.last_duration_ms), cleared)
        };
        if let Some(st) = cleared_sleep {
            (self.event_cb)(EngineEvent::SleepTimerChanged(st));
        }
        (self.event_cb)(EngineEvent::SongStarted { song });
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn pause(&self) {
        let pos = self.counters.current_position_ms();
        self.counters.is_playing.store(false, Ordering::SeqCst);
        let snap = {
            let mut guard = self.inner.lock();
            if guard.status == "playing" {
                guard.status = "paused".to_string();
                guard.last_position_ms = pos;
            }
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(guard.last_position_ms, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn resume(&self) {
        let (need_load, song_and_pos) = {
            let guard = self.inner.lock();
            if guard.status == "paused" {
                if self.counters.current_generation.load(Ordering::Relaxed) == 0 {
                    (true, guard.current_song().map(|s| (s, guard.last_position_ms, if guard.gapless { guard.peek_next_song() } else { None })))
                } else {
                    (false, None)
                }
            } else {
                (false, None)
            }
        };

        if need_load {
            if let Some((song, pos, next)) = song_and_pos {
                self.start_track_decode(song, pos, next);
                return;
            }
        }

        let (snap, cleared_sleep) = {
            let mut guard = self.inner.lock();
            if guard.current_song().is_some() {
                self.counters.trigger_declick();
                self.counters.is_playing.store(true, Ordering::SeqCst);
                guard.status = "playing".to_string();
            }
            let cleared = if guard.sleep_triggered {
                guard.sleep_triggered = false;
                guard.sleep_triggered_reason = None;
                Some(guard.sleep_timer_state())
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), cleared)
        };
        if let Some(st) = cleared_sleep {
            (self.event_cb)(EngineEvent::SleepTimerChanged(st));
        }
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn toggle_play_pause(&self) {
        let status = self.inner.lock().status.clone();
        if status == "playing" {
            self.pause();
        } else {
            self.resume();
        }
    }

    pub fn stop(&self) {
        self.counters.is_playing.store(false, Ordering::SeqCst);
        let _ = self.decode_tx.send(DecodeCommand::Stop);
        let _ = self.audio_ctrl_tx.send(AudioControlMsg::FlushBuffer);
        self.counters.frames_played_in_track.store(0, Ordering::SeqCst);
        self.counters.track_base_ms.store(0, Ordering::SeqCst);

        let snap = {
            let mut guard = self.inner.lock();
            guard.status = "stopped".to_string();
            guard.last_position_ms = 0;
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(0, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn seek_to(&self, position_ms: u64) {
        let (song, next, was_playing) = {
            let mut guard = self.inner.lock();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            let clamped = if dur > 0 {
                position_ms.min(dur)
            } else {
                position_ms
            };
            guard.last_position_ms = clamped;
            let song = guard.current_song();
            let next = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let playing = guard.status == "playing";
            (song.map(|s| (s, clamped)), next, playing)
        };

        if let Some((s, clamped)) = song {
            if was_playing {
                self.start_track_decode(s, clamped, next);
            } else {
                // Reset generation so resume loads from the new seek position
                self.counters.current_generation.store(0, Ordering::SeqCst);
                self.counters.track_base_ms.store(clamped, Ordering::SeqCst);
                self.counters.frames_played_in_track.store(0, Ordering::SeqCst);
                let snap = {
                    let guard = self.inner.lock();
                    let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
                    guard.snapshot(clamped, dur)
                };
                (self.event_cb)(EngineEvent::StateChanged(snap));
            }
        }
    }

    pub fn next_track(&self) {
        let next_info = {
            let mut guard = self.inner.lock();
            if guard.play_order.is_empty() {
                None
            } else {
                let next_pos = match guard.order_pos {
                    Some(p) if p + 1 < guard.play_order.len() => Some(p + 1),
                    Some(_) if guard.repeat_mode == "all" || guard.repeat_mode == "one" => Some(0),
                    None => Some(0),
                    _ => None,
                };
                if let Some(np) = next_pos {
                    guard.order_pos = Some(np);
                    let song = guard.current_song();
                    let peek = if guard.gapless {
                        guard.peek_next_song()
                    } else {
                        None
                    };
                    song.map(|s| (s, peek))
                } else {
                    None
                }
            }
        };

        if let Some((song, peek)) = next_info {
            self.start_track_decode(song, 0, peek);
        } else {
            self.stop();
        }
    }

    pub fn previous_track(&self) {
        let pos_ms = self.counters.current_position_ms();
        if pos_ms > 3000 {
            self.seek_to(0);
            return;
        }

        let prev_info = {
            let mut guard = self.inner.lock();
            if guard.play_order.is_empty() {
                None
            } else {
                let prev_pos = match guard.order_pos {
                    Some(p) if p > 0 => p - 1,
                    Some(_) if guard.repeat_mode == "all" => guard.play_order.len() - 1,
                    _ => 0,
                };
                guard.order_pos = Some(prev_pos);
                let song = guard.current_song();
                let peek = if guard.gapless {
                    guard.peek_next_song()
                } else {
                    None
                };
                song.map(|s| (s, peek))
            }
        };

        if let Some((song, peek)) = prev_info {
            self.start_track_decode(song, 0, peek);
        }
    }

    pub fn set_volume(&self, volume: f32) {
        let v = volume.clamp(0.0, 1.0);
        self.counters.volume_bits.store(v.to_bits(), Ordering::Relaxed);
        let snap = {
            let mut guard = self.inner.lock();
            guard.volume = v;
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(pos, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn set_muted(&self, muted: bool) {
        self.counters.muted.store(muted, Ordering::Relaxed);
        let snap = {
            let mut guard = self.inner.lock();
            guard.muted = muted;
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(pos, dur)
        };
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn set_shuffle(&self, shuffle: bool) {
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            guard.shuffle = shuffle;
            let cur_idx = guard.current_queue_index();
            guard.rebuild_play_order(cur_idx);
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };
        let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn set_repeat_mode(&self, mode: String) {
        let normalized = match mode.as_str() {
            "all" | "one" => mode,
            _ => "off".to_string(),
        };
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            guard.repeat_mode = normalized;
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };
        let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn set_gapless(&self, gapless: bool) {
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            guard.gapless = gapless;
            let peek = if gapless { guard.peek_next_song() } else { None };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };
        let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
        (self.event_cb)(EngineEvent::StateChanged(snap));
    }

    pub fn add_to_queue(&self, songs: Vec<Song>) {
        let playable: Vec<Song> = songs.into_iter().filter(|s| s.status == "ok").collect();
        if playable.is_empty() {
            return;
        }
        let mut play_first: Option<Song> = None;
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            let was_empty = guard.queue.is_empty();
            let base = guard.queue.len();
            guard.queue.extend(playable);
            for idx in base..guard.queue.len() {
                guard.play_order.push(idx);
            }
            if was_empty {
                guard.order_pos = Some(0);
                play_first = guard.current_song();
            }
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };

        if let Some(song) = play_first {
            self.start_track_decode(song, 0, peek);
        } else {
            let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
            (self.event_cb)(EngineEvent::StateChanged(snap));
        }
    }

    pub fn play_next_in_queue(&self, songs: Vec<Song>) {
        let playable: Vec<Song> = songs.into_iter().filter(|s| s.status == "ok").collect();
        if playable.is_empty() {
            return;
        }
        let mut play_first: Option<Song> = None;
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            if guard.queue.is_empty() {
                guard.queue = playable;
                guard.rebuild_play_order(Some(0));
                play_first = guard.current_song();
            } else {
                let insert_queue_idx = guard
                    .current_queue_index()
                    .map(|i| i + 1)
                    .unwrap_or(guard.queue.len());
                let count = playable.len();
                for (offset, s) in playable.into_iter().enumerate() {
                    guard.queue.insert(insert_queue_idx + offset, s);
                }
                // Shift existing indices >= insert_queue_idx
                for idx in &mut guard.play_order {
                    if *idx >= insert_queue_idx {
                        *idx += count;
                    }
                }
                let insert_order_pos = guard.order_pos.map(|p| p + 1).unwrap_or(0);
                for offset in 0..count {
                    guard
                        .play_order
                        .insert(insert_order_pos + offset, insert_queue_idx + offset);
                }
            }
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };

        if let Some(song) = play_first {
            self.start_track_decode(song, 0, peek);
        } else {
            let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
            (self.event_cb)(EngineEvent::StateChanged(snap));
        }
    }

    pub fn remove_from_queue(&self, queue_index: usize) {
        let mut start_new: Option<(Song, Option<Song>)> = None;
        let mut stop_now = false;
        let (snap, peek) = {
            let mut guard = self.inner.lock();
            if queue_index >= guard.queue.len() {
                return;
            }
            let cur_q_idx = guard.current_queue_index();
            guard.queue.remove(queue_index);
            guard.play_order.retain(|&x| x != queue_index);
            for idx in &mut guard.play_order {
                if *idx > queue_index {
                    *idx -= 1;
                }
            }
            if guard.queue.is_empty() {
                guard.order_pos = None;
                stop_now = true;
            } else if cur_q_idx == Some(queue_index) {
                if let Some(pos) = guard.order_pos {
                    let clamped = pos.min(guard.play_order.len() - 1);
                    guard.order_pos = Some(clamped);
                    if guard.status == "playing" {
                        let s = guard.current_song();
                        let p = if guard.gapless {
                            guard.peek_next_song()
                        } else {
                            None
                        };
                        if let Some(song) = s {
                            start_new = Some((song, p));
                        }
                    }
                }
            } else if let Some(cur) = cur_q_idx {
                let adjusted_cur = if cur > queue_index { cur - 1 } else { cur };
                guard.order_pos = guard.play_order.iter().position(|&x| x == adjusted_cur);
            }
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            let pos = self.counters.current_position_ms();
            let dur = self.counters.track_duration_ms.load(Ordering::Relaxed);
            (guard.snapshot(pos, dur), peek)
        };

        if stop_now {
            self.stop();
        } else if let Some((song, p)) = start_new {
            self.start_track_decode(song, 0, p);
        } else {
            let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
            (self.event_cb)(EngineEvent::StateChanged(snap));
        }
    }

    pub fn set_visualizer_enabled(&self, enabled: bool) {
        self.visualizer_tap.set_enabled(enabled);
        self.inner.lock().visualizer_enabled = enabled;
    }

    // --- Sleep Mode Timer ---

    pub fn get_sleep_timer(&self) -> SleepTimerState {
        self.inner.lock().sleep_timer_state()
    }

    pub fn set_sleep_timer_minutes(&self, minutes: u32) -> SleepTimerState {
        let mins = minutes.clamp(1, 480);
        let state = {
            let mut guard = self.inner.lock();
            guard.sleep_mode = "minutes".to_string();
            guard.sleep_active = true;
            guard.sleep_target_value = mins;
            guard.sleep_remaining_songs = 0;
            guard.sleep_deadline = Some(Instant::now() + Duration::from_secs(mins as u64 * 60));
            guard.sleep_triggered = false;
            guard.sleep_triggered_reason = None;
            guard.sleep_timer_state()
        };
        (self.event_cb)(EngineEvent::SleepTimerChanged(state.clone()));
        state
    }

    pub fn set_sleep_timer_songs(&self, songs: u32) -> SleepTimerState {
        let count = songs.clamp(1, 999);
        let (state, peek) = {
            let mut guard = self.inner.lock();
            guard.sleep_mode = "songs".to_string();
            guard.sleep_active = true;
            guard.sleep_target_value = count;
            guard.sleep_remaining_songs = count;
            guard.sleep_deadline = None;
            guard.sleep_triggered = false;
            guard.sleep_triggered_reason = None;
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            (guard.sleep_timer_state(), peek)
        };
        let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
        (self.event_cb)(EngineEvent::SleepTimerChanged(state.clone()));
        state
    }

    pub fn cancel_sleep_timer(&self) -> SleepTimerState {
        let (state, peek) = {
            let mut guard = self.inner.lock();
            guard.sleep_mode = "off".to_string();
            guard.sleep_active = false;
            guard.sleep_target_value = 0;
            guard.sleep_remaining_songs = 0;
            guard.sleep_deadline = None;
            guard.sleep_triggered = false;
            guard.sleep_triggered_reason = None;
            let peek = if guard.gapless {
                guard.peek_next_song()
            } else {
                None
            };
            (guard.sleep_timer_state(), peek)
        };
        let _ = self.decode_tx.send(DecodeCommand::UpdateNextGapless(peek));
        (self.event_cb)(EngineEvent::SleepTimerChanged(state.clone()));
        state
    }

    pub fn dismiss_sleep_timer_triggered(&self) -> SleepTimerState {
        let state = {
            let mut guard = self.inner.lock();
            guard.sleep_triggered = false;
            guard.sleep_triggered_reason = None;
            guard.sleep_timer_state()
        };
        (self.event_cb)(EngineEvent::SleepTimerChanged(state.clone()));
        state
    }

    #[doc(hidden)]
    pub fn simulate_track_end_for_test(&self) {
        handle_track_finished(
            &self.inner,
            &self.counters,
            &self.decode_tx,
            &self.audio_ctrl_tx,
            &self.event_cb,
            false,
        );
    }

    // --- Equalizer ---

    pub fn get_eq_state(&self) -> EqStatePayload {
        let settings = self.inner.lock().eq.clone();
        let sr = self.counters.device_sample_rate.load(Ordering::Relaxed).max(44100) as f64;
        let response_curve = compute_response_curve(&settings, sr, 96);
        EqStatePayload {
            settings,
            response_curve,
        }
    }

    pub fn apply_eq_settings(&self, settings: EqSettings) -> EqStatePayload {
        let sr = self.counters.device_sample_rate.load(Ordering::Relaxed).max(44100) as f64;
        let mut clean = settings;
        let target_len = clean.mode.frequencies().len();
        if clean.bands_db.len() != target_len {
            clean.bands_db = crate::audio::eq::resample_band_gains(&clean.bands_db, target_len);
        }
        clean.preamp_db = clean.preamp_db.clamp(-12.0, 12.0);
        for g in &mut clean.bands_db {
            *g = g.clamp(-12.0, 12.0);
        }

        self.inner.lock().eq = clean.clone();
        let _ = self.audio_ctrl_tx.send(AudioControlMsg::SetEq(clean.clone()));
        let response_curve = compute_response_curve(&clean, sr, 96);
        EqStatePayload {
            settings: clean,
            response_curve,
        }
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::SeqCst);
        let _ = self.decode_tx.send(DecodeCommand::Shutdown);
        let _ = self.supervisor_tx.send(StreamSupervisorCmd::Shutdown);
        let handles = std::mem::take(&mut *self.threads.lock());
        for h in handles {
            let _ = h.join();
        }
    }
}

fn handle_track_finished(
    inner: &Arc<Mutex<InnerState>>,
    counters: &Arc<SharedEngineCounters>,
    decode_tx: &Sender<DecodeCommand>,
    ctrl_tx: &Sender<AudioControlMsg>,
    event_cb: &Arc<dyn Fn(EngineEvent) + Send + Sync>,
    was_gapless_transition: bool,
) {
    // Check song-count Sleep Mode before advancing to next track
    let sleep_result = {
        let mut guard = inner.lock();
        if guard.sleep_active && guard.sleep_mode == "songs" {
            guard.sleep_remaining_songs = guard.sleep_remaining_songs.saturating_sub(1);
            if guard.sleep_remaining_songs == 0 {
                let target = guard.sleep_target_value;
                guard.sleep_active = false;
                guard.sleep_mode = "off".to_string();
                guard.sleep_triggered = true;
                guard.sleep_triggered_reason = Some(format!(
                    "Sleep mode triggered — paused after {} song{}",
                    target,
                    if target == 1 { "" } else { "s" }
                ));
                counters.is_playing.store(false, Ordering::SeqCst);
                let _ = decode_tx.send(DecodeCommand::Stop);
                let _ = ctrl_tx.send(AudioControlMsg::FlushBuffer);
                counters.frames_played_in_track.store(0, Ordering::SeqCst);
                counters.track_base_ms.store(0, Ordering::SeqCst);
                guard.status = "paused".to_string();
                guard.last_position_ms = 0;
                let dur = counters.track_duration_ms.load(Ordering::Relaxed);
                Some((
                    Some(guard.snapshot(0, dur)),
                    guard.sleep_timer_state(),
                    true,
                ))
            } else {
                Some((None, guard.sleep_timer_state(), false))
            }
        } else {
            None
        }
    };

    if let Some((snap_opt, sleep_state, stop_here)) = sleep_result {
        if let Some(snap) = snap_opt {
            (event_cb)(EngineEvent::StateChanged(snap));
        }
        (event_cb)(EngineEvent::SleepTimerChanged(sleep_state));
        if stop_here {
            return;
        }
    }

    let next_action = {
        let mut guard = inner.lock();
        if guard.play_order.is_empty() {
            None
        } else if guard.repeat_mode == "one" {
            guard.current_song().map(|s| (s, guard.peek_next_song()))
        } else if let Some(pos) = guard.order_pos {
            if pos + 1 < guard.play_order.len() {
                guard.order_pos = Some(pos + 1);
                guard
                    .current_song()
                    .map(|s| (s, if guard.gapless { guard.peek_next_song() } else { None }))
            } else if guard.repeat_mode == "all" {
                guard.order_pos = Some(0);
                guard
                    .current_song()
                    .map(|s| (s, if guard.gapless { guard.peek_next_song() } else { None }))
            } else {
                None
            }
        } else {
            None
        }
    };

    if let Some((next_song, peek_after)) = next_action {
        if was_gapless_transition {
            // Audio is ALREADY streaming seamlessly from ringbuf! Just update metadata & counters.
            counters.frames_played_in_track.store(0, Ordering::SeqCst);
            counters.track_base_ms.store(0, Ordering::SeqCst);
            counters
                .track_duration_ms
                .store(next_song.duration_ms.max(0) as u64, Ordering::SeqCst);
            let snap = {
                let mut guard = inner.lock();
                guard.status = "playing".to_string();
                guard.last_position_ms = 0;
                guard.last_duration_ms = next_song.duration_ms.max(0) as u64;
                guard.snapshot(0, guard.last_duration_ms)
            };
            let _ = decode_tx.send(DecodeCommand::UpdateNextGapless(peek_after));
            (event_cb)(EngineEvent::SongStarted { song: next_song });
            (event_cb)(EngineEvent::StateChanged(snap));
        } else {
            let gen = counters.current_generation.fetch_add(1, Ordering::SeqCst) + 1;
            let _ = ctrl_tx.send(AudioControlMsg::FlushBuffer);
            counters.frames_played_in_track.store(0, Ordering::SeqCst);
            counters.frames_consumed_since_load.store(0, Ordering::SeqCst);
            counters.track_base_ms.store(0, Ordering::SeqCst);
            counters
                .track_duration_ms
                .store(next_song.duration_ms.max(0) as u64, Ordering::SeqCst);
            counters.transition_at_pushed_frame.store(u64::MAX, Ordering::SeqCst);
            counters.decoder_eof.store(false, Ordering::SeqCst);
            counters.trigger_declick();

            let _ = decode_tx.send(DecodeCommand::LoadTrack {
                song: next_song.clone(),
                start_ms: 0,
                next_gapless_song: peek_after,
                generation: gen,
            });
            let snap = {
                let mut guard = inner.lock();
                guard.status = "playing".to_string();
                guard.last_position_ms = 0;
                guard.last_duration_ms = next_song.duration_ms.max(0) as u64;
                guard.snapshot(0, guard.last_duration_ms)
            };
            (event_cb)(EngineEvent::SongStarted { song: next_song });
            (event_cb)(EngineEvent::StateChanged(snap));
        }
    } else {
        counters.is_playing.store(false, Ordering::SeqCst);
        let _ = decode_tx.send(DecodeCommand::Stop);
        let _ = ctrl_tx.send(AudioControlMsg::FlushBuffer);
        counters.frames_played_in_track.store(0, Ordering::SeqCst);
        counters.track_base_ms.store(0, Ordering::SeqCst);
        let snap = {
            let mut guard = inner.lock();
            guard.status = "stopped".to_string();
            guard.last_position_ms = 0;
            let dur = counters.track_duration_ms.load(Ordering::Relaxed);
            guard.snapshot(0, dur)
        };
        (event_cb)(EngineEvent::StateChanged(snap));
    }
}

fn decoder_thread_loop(
    rx: Receiver<DecodeCommand>,
    mut prod: HeapProd<f32>,
    counters: Arc<SharedEngineCounters>,
    event_cb: Arc<dyn Fn(EngineEvent) + Send + Sync>,
    gapless_adv_tx: Sender<u64>,
) {
    struct ActiveDecode {
        decoder: AudioDecoder,
        resampler: StereoResampler,
        generation: u64,
        next_gapless: Option<Song>,
        frames_pushed_total: u64,
    }

    let mut active: Option<ActiveDecode> = None;
    let mut raw_chunk = Vec::with_capacity(8192);
    let mut resampled_chunk = Vec::with_capacity(8192);

    loop {
        // Drain pending commands
        let cmd_opt = if active.is_none() {
            match rx.recv() {
                Ok(c) => Some(c),
                Err(_) => break,
            }
        } else {
            rx.try_recv().ok()
        };

        if let Some(cmd) = cmd_opt {
            match cmd {
                DecodeCommand::LoadTrack {
                    song,
                    start_ms,
                    next_gapless_song,
                    generation,
                } => {
                    let path = PathBuf::from(&song.file_path);
                    match AudioDecoder::open(&path) {
                        Ok(mut dec) => {
                            if start_ms > 0 {
                                let _ = dec.seek(start_ms);
                            }
                            let dev_sr = counters.device_sample_rate.load(Ordering::Relaxed).max(44100);
                            if dec.duration_ms() > 0 && counters.track_duration_ms.load(Ordering::Relaxed) == 0 {
                                counters.track_duration_ms.store(dec.duration_ms(), Ordering::Relaxed);
                            }
                            let resampler = StereoResampler::new(dec.sample_rate(), dev_sr);
                            active = Some(ActiveDecode {
                                decoder: dec,
                                resampler,
                                generation,
                                next_gapless: next_gapless_song,
                                frames_pushed_total: 0,
                            });
                        }
                        Err(err) => {
                            active = None;
                            counters.decoder_eof.store(true, Ordering::SeqCst);
                            (event_cb)(EngineEvent::TrackError {
                                song_id: song.id,
                                message: err,
                            });
                        }
                    }
                    continue;
                }
                DecodeCommand::UpdateNextGapless(next) => {
                    if let Some(a) = &mut active {
                        a.next_gapless = next;
                    }
                    continue;
                }
                DecodeCommand::Stop => {
                    active = None;
                    continue;
                }
                DecodeCommand::Shutdown => {
                    break;
                }
            }
        }

        let Some(act) = active.as_mut() else {
            continue;
        };

        // Check if gapless transition point has been consumed by audio thread
        let trans_frame = counters.transition_at_pushed_frame.load(Ordering::Relaxed);
        if trans_frame != u64::MAX {
            let consumed = counters.frames_consumed_since_load.load(Ordering::Relaxed);
            if consumed >= trans_frame {
                counters.transition_at_pushed_frame.store(u64::MAX, Ordering::SeqCst);
                let _ = gapless_adv_tx.send(act.generation);
            }
        }

        // Only decode ahead when ringbuf has room
        if prod.vacant_len() < 16384 {
            thread::sleep(Duration::from_millis(8));
            continue;
        }

        match act.decoder.read_stereo_chunk(&mut raw_chunk) {
            Ok(true) => {
                act.resampler.process(&raw_chunk, &mut resampled_chunk);
                let mut offset = 0;
                while offset < resampled_chunk.len() {
                    if counters.current_generation.load(Ordering::Relaxed) != act.generation {
                        break;
                    }
                    let pushed = prod.push_slice(&resampled_chunk[offset..]);
                    act.frames_pushed_total += (pushed / 2) as u64;
                    offset += pushed;
                    if offset < resampled_chunk.len() {
                        thread::sleep(Duration::from_millis(5));
                    }
                }
            }
            Ok(false) => {
                // Current track hit EOF! Attempt gapless preload if queued
                if let Some(next_song) = act.next_gapless.take() {
                    let next_path = PathBuf::from(&next_song.file_path);
                    if let Ok(next_dec) = AudioDecoder::open(&next_path) {
                        let dev_sr = counters.device_sample_rate.load(Ordering::Relaxed).max(44100);
                        let next_resampler = StereoResampler::new(next_dec.sample_rate(), dev_sr);
                        counters
                            .transition_at_pushed_frame
                            .store(act.frames_pushed_total, Ordering::SeqCst);
                        act.decoder = next_dec;
                        act.resampler = next_resampler;
                        continue;
                    } else {
                        (event_cb)(EngineEvent::TrackError {
                            song_id: next_song.id,
                            message: format!("Missing or unreadable next track: {}", next_song.title),
                        });
                    }
                }
                counters.decoder_eof.store(true, Ordering::SeqCst);
                active = None;
            }
            Err(err) => {
                (event_cb)(EngineEvent::TrackError {
                    song_id: 0,
                    message: err,
                });
                counters.decoder_eof.store(true, Ordering::SeqCst);
                active = None;
            }
        }
    }
}

fn build_cpal_stream(
    device_name: Option<&str>,
    counters: Arc<SharedEngineCounters>,
    tap: Arc<VisualizerTap>,
    cons: Arc<Mutex<HeapCons<f32>>>,
    ctrl_rx: Arc<Mutex<Receiver<AudioControlMsg>>>,
    dsp: Arc<Mutex<EqualizerDsp>>,
) -> Result<(Stream, u32), String> {
    let host = cpal::default_host();
    let device = if let Some(name) = device_name {
        host.output_devices()
            .map_err(|e| format!("Failed to enumerate audio devices: {e}"))?
            .find(|d| d.name().ok().as_deref() == Some(name))
            .or_else(|| host.default_output_device())
            .ok_or_else(|| "No audio output device available".to_string())?
    } else {
        host.default_output_device()
            .ok_or_else(|| "No default audio output device available".to_string())?
    };

    let supported = device
        .default_output_config()
        .map_err(|e| format!("No default output config: {e}"))?;
    let sample_format = supported.sample_format();
    let sample_rate = supported.sample_rate().0;
    let channels = supported.channels().max(1) as usize;

    {
        dsp.lock().update_sample_rate(sample_rate as f64);
    }

    let config: StreamConfig = supported.into();
    let err_fn = |err| log::error!("cpal output stream error: {err}");

    let stream = match sample_format {
        SampleFormat::F32 => device.build_output_stream(
            &config,
            move |data: &mut [f32], _| {
                fill_audio_buffer_f32(
                    data,
                    channels,
                    &counters,
                    &tap,
                    &cons,
                    &ctrl_rx,
                    &dsp,
                    sample_rate,
                );
            },
            err_fn,
            None,
        ),
        SampleFormat::I16 => device.build_output_stream(
            &config,
            move |data: &mut [i16], _| {
                let frames = data.len() / channels;
                let mut temp = vec![0.0_f32; frames * 2];
                fill_audio_buffer_stereo(
                    &mut temp,
                    &counters,
                    &tap,
                    &cons,
                    &ctrl_rx,
                    &dsp,
                    sample_rate,
                );
                for f in 0..frames {
                    let l = (temp[f * 2].clamp(-1.0, 1.0) * 32767.0) as i16;
                    let r = (temp[f * 2 + 1].clamp(-1.0, 1.0) * 32767.0) as i16;
                    for c in 0..channels {
                        data[f * channels + c] = if c % 2 == 0 { l } else { r };
                    }
                }
            },
            err_fn,
            None,
        ),
        SampleFormat::U16 => device.build_output_stream(
            &config,
            move |data: &mut [u16], _| {
                let frames = data.len() / channels;
                let mut temp = vec![0.0_f32; frames * 2];
                fill_audio_buffer_stereo(
                    &mut temp,
                    &counters,
                    &tap,
                    &cons,
                    &ctrl_rx,
                    &dsp,
                    sample_rate,
                );
                for f in 0..frames {
                    let l = ((temp[f * 2].clamp(-1.0, 1.0) * 0.5 + 0.5) * 65535.0) as u16;
                    let r = ((temp[f * 2 + 1].clamp(-1.0, 1.0) * 0.5 + 0.5) * 65535.0) as u16;
                    for c in 0..channels {
                        data[f * channels + c] = if c % 2 == 0 { l } else { r };
                    }
                }
            },
            err_fn,
            None,
        ),
        other => return Err(format!("Unsupported device sample format: {other:?}")),
    }
    .map_err(|e| format!("Failed to build output stream: {e}"))?;

    Ok((stream, sample_rate))
}

fn fill_audio_buffer_f32(
    data: &mut [f32],
    channels: usize,
    counters: &SharedEngineCounters,
    tap: &VisualizerTap,
    cons: &Mutex<HeapCons<f32>>,
    ctrl_rx: &Mutex<Receiver<AudioControlMsg>>,
    dsp: &Mutex<EqualizerDsp>,
    sample_rate: u32,
) {
    if channels == 2 {
        fill_audio_buffer_stereo(data, counters, tap, cons, ctrl_rx, dsp, sample_rate);
    } else {
        let frames = data.len() / channels;
        let mut stereo = vec![0.0_f32; frames * 2];
        fill_audio_buffer_stereo(&mut stereo, counters, tap, cons, ctrl_rx, dsp, sample_rate);
        for f in 0..frames {
            let l = stereo[f * 2];
            let r = stereo[f * 2 + 1];
            for c in 0..channels {
                data[f * channels + c] = if c % 2 == 0 { l } else { r };
            }
        }
    }
}

fn fill_audio_buffer_stereo(
    stereo: &mut [f32],
    counters: &SharedEngineCounters,
    tap: &VisualizerTap,
    cons: &Mutex<HeapCons<f32>>,
    ctrl_rx: &Mutex<Receiver<AudioControlMsg>>,
    dsp: &Mutex<EqualizerDsp>,
    sample_rate: u32,
) {
    let mut flush = false;
    if let Some(rx_guard) = ctrl_rx.try_lock() {
        while let Ok(msg) = rx_guard.try_recv() {
            match msg {
                AudioControlMsg::SetEq(settings) => {
                    if let Some(mut dsp_guard) = dsp.try_lock() {
                        dsp_guard.update(settings, sample_rate as f64);
                    }
                }
                AudioControlMsg::FlushBuffer => {
                    flush = true;
                }
            }
        }
    }

    if flush {
        if let Some(mut c) = cons.try_lock() {
            c.clear();
        }
    }

    if !counters.is_playing.load(Ordering::Relaxed) {
        stereo.fill(0.0);
        return;
    }

    let popped = if let Some(mut c) = cons.try_lock() {
        c.pop_slice(stereo)
    } else {
        0
    };

    if popped < stereo.len() {
        stereo[popped..].fill(0.0);
    }

    let frames_popped = (popped / 2) as u64;
    if frames_popped > 0 {
        counters
            .frames_played_in_track
            .fetch_add(frames_popped, Ordering::Relaxed);
        counters
            .frames_consumed_since_load
            .fetch_add(frames_popped, Ordering::Relaxed);
    }

    // Apply real-time multi-band Biquad EQ + soft-knee anti-clipping limiter
    if let Some(mut dsp_guard) = dsp.try_lock() {
        dsp_guard.process_stereo_interleaved(stereo);
    }

    // Feed live visualization tap (post-EQ)
    tap.push_stereo(stereo);

    // Apply de-click ramp + master volume & mute
    let vol = if counters.muted.load(Ordering::Relaxed) {
        0.0
    } else {
        f32::from_bits(counters.volume_bits.load(Ordering::Relaxed))
    };

    let mut rem = counters.declick_samples_remaining.load(Ordering::Relaxed);
    let total = counters.declick_total_samples.load(Ordering::Relaxed).max(1);
    if rem > 0 {
        for frame in stereo.chunks_exact_mut(2) {
            let env = if rem > 0 {
                let done = total.saturating_sub(rem) as f32 / total as f32;
                rem -= 1;
                done
            } else {
                1.0
            };
            let g = vol * env;
            frame[0] *= g;
            frame[1] *= g;
        }
        counters.declick_samples_remaining.store(rem, Ordering::Relaxed);
    } else if (vol - 1.0).abs() > 1e-4 {
        for s in stereo.iter_mut() {
            *s *= vol;
        }
    }
}
