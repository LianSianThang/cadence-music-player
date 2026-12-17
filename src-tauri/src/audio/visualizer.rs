use rustfft::{num_complex::Complex, FftPlanner};
use serde::{Deserialize, Serialize};
use std::f32::consts::PI;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
use std::sync::Arc;

const TAP_FRAMES: usize = 2048;
const TAP_LEN: usize = TAP_FRAMES * 2; // stereo interleaved
const FFT_SIZE: usize = 2048;
const NUM_BARS: usize = 64;
const NUM_WAVE_POINTS: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualizerFrame {
    pub bars: Vec<f32>,
    pub waveform: Vec<f32>,
    pub peak_l: f32,
    pub peak_r: f32,
}

/// Wait-free stereo PCM tap written by the audio callback and read by the FFT thread.
pub struct VisualizerTap {
    enabled: AtomicBool,
    samples: Vec<AtomicU32>,
    write_pos: AtomicUsize,
}

impl VisualizerTap {
    pub fn new() -> Arc<Self> {
        let mut samples = Vec::with_capacity(TAP_LEN);
        for _ in 0..TAP_LEN {
            samples.push(AtomicU32::new(0));
        }
        Arc::new(Self {
            enabled: AtomicBool::new(false),
            samples,
            write_pos: AtomicUsize::new(0),
        })
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    #[inline]
    pub fn push_stereo(&self, stereo: &[f32]) {
        if !self.enabled.load(Ordering::Relaxed) {
            return;
        }
        let mut pos = self.write_pos.load(Ordering::Relaxed);
        for &s in stereo {
            self.samples[pos % TAP_LEN].store(s.to_bits(), Ordering::Relaxed);
            pos = pos.wrapping_add(1);
        }
        self.write_pos.store(pos, Ordering::Release);
    }

    pub fn snapshot_stereo(&self, dst: &mut [f32; TAP_LEN]) {
        let end = self.write_pos.load(Ordering::Acquire);
        let start = end.wrapping_sub(TAP_LEN);
        for (i, slot) in dst.iter_mut().enumerate() {
            let bits = self.samples[(start + i) % TAP_LEN].load(Ordering::Relaxed);
            *slot = f32::from_bits(bits);
        }
    }
}

pub struct SpectrumAnalyzer {
    fft: Arc<dyn rustfft::Fft<f32>>,
    window: Vec<f32>,
    scratch: Vec<Complex<f32>>,
    smoothed_bars: Vec<f32>,
    raw_buf: Box<[f32; TAP_LEN]>,
}

impl SpectrumAnalyzer {
    pub fn new() -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let window: Vec<f32> = (0..FFT_SIZE)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
            .collect();
        let scratch = vec![Complex::new(0.0, 0.0); FFT_SIZE];
        Self {
            fft,
            window,
            scratch,
            smoothed_bars: vec![0.0; NUM_BARS],
            raw_buf: Box::new([0.0; TAP_LEN]),
        }
    }

    pub fn compute_frame(&mut self, tap: &VisualizerTap, sample_rate: u32) -> VisualizerFrame {
        tap.snapshot_stereo(&mut self.raw_buf);

        let mut peak_l = 0.0_f32;
        let mut peak_r = 0.0_f32;

        for i in 0..FFT_SIZE {
            let l = self.raw_buf[i * 2];
            let r = self.raw_buf[i * 2 + 1];
            peak_l = peak_l.max(l.abs());
            peak_r = peak_r.max(r.abs());
            let mono = 0.5 * (l + r);
            self.scratch[i] = Complex::new(mono * self.window[i], 0.0);
        }

        // Downsample time-domain waveform
        let step = FFT_SIZE / NUM_WAVE_POINTS;
        let mut waveform = Vec::with_capacity(NUM_WAVE_POINTS);
        for w in 0..NUM_WAVE_POINTS {
            let start = w * step;
            let mut sum = 0.0_f32;
            let mut max_abs = 0.0_f32;
            let mut signed = 0.0_f32;
            for k in 0..step {
                let idx = (start + k) * 2;
                let mono = 0.5 * (self.raw_buf[idx] + self.raw_buf[idx + 1]);
                sum += mono;
                if mono.abs() > max_abs {
                    max_abs = mono.abs();
                    signed = mono;
                }
            }
            let _ = sum;
            waveform.push(signed.clamp(-1.0, 1.0));
        }

        self.fft.process(&mut self.scratch);

        let nyquist = (sample_rate as f32 * 0.5).max(8000.0);
        let bin_hz = (sample_rate as f32).max(16000.0) / FFT_SIZE as f32;
        let f_min = 24.0_f32;
        let f_max = 18000.0_f32.min(nyquist * 0.95);
        let max_bin = FFT_SIZE / 2 - 1;

        for b in 0..NUM_BARS {
            let t0 = b as f32 / NUM_BARS as f32;
            let t1 = (b + 1) as f32 / NUM_BARS as f32;
            let f0 = f_min * (f_max / f_min).powf(t0);
            let f1 = f_min * (f_max / f_min).powf(t1);

            let bin0 = ((f0 / bin_hz).floor() as usize).clamp(1, max_bin);
            let bin1 = ((f1 / bin_hz).ceil() as usize).clamp(bin0, max_bin);

            let mut max_mag = 0.0_f32;
            for bin in bin0..=bin1 {
                let mag = self.scratch[bin].norm() / (FFT_SIZE as f32 * 0.25);
                if mag > max_mag {
                    max_mag = mag;
                }
            }

            let db = 20.0 * (max_mag + 1e-6).log10();
            // Map -62 dB .. -2 dB to 0.0 .. 1.0
            let norm = ((db + 62.0) / 60.0).clamp(0.0, 1.0);
            let prev = self.smoothed_bars[b];
            self.smoothed_bars[b] = if norm > prev {
                prev * 0.35 + norm * 0.65
            } else {
                prev * 0.80 + norm * 0.20
            };
        }

        VisualizerFrame {
            bars: self.smoothed_bars.clone(),
            waveform,
            peak_l: peak_l.min(1.0),
            peak_r: peak_r.min(1.0),
        }
    }
}
