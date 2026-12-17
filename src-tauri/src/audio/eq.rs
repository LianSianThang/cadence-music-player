use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const FREQS_5_BAND: [f64; 5] = [60.0, 230.0, 910.0, 3600.0, 14000.0];
pub const FREQS_10_BAND: [f64; 10] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EqMode {
    #[serde(rename = "5band")]
    FiveBand,
    #[serde(rename = "10band")]
    TenBand,
}

impl EqMode {
    pub fn from_str_lossy(s: &str) -> Self {
        if s == "5band" {
            Self::FiveBand
        } else {
            Self::TenBand
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::FiveBand => "5band",
            Self::TenBand => "10band",
        }
    }

    pub fn frequencies(&self) -> &'static [f64] {
        match self {
            Self::FiveBand => &FREQS_5_BAND,
            Self::TenBand => &FREQS_10_BAND,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqSettings {
    pub enabled: bool,
    pub mode: EqMode,
    pub preamp_db: f32,
    pub bands_db: Vec<f32>,
    pub active_preset: String,
}

impl Default for EqSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            mode: EqMode::TenBand,
            preamp_db: 0.0,
            bands_db: vec![0.0; 10],
            active_preset: "Flat".to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
enum FilterKind {
    LowShelf,
    Peaking,
    HighShelf,
}

/// Direct Form II Transposed biquad filter in f64 precision.
#[derive(Debug, Clone, Copy)]
struct BiquadFilter {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl BiquadFilter {
    fn identity() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    /// Updates coefficients using RBJ Audio EQ Cookbook formulas WITHOUT resetting z1/z2 delay state.
    fn update_coefficients(&mut self, kind: FilterKind, freq_hz: f64, sample_rate: f64, q: f64, gain_db: f64) {
        if sample_rate <= 0.0 || freq_hz >= sample_rate * 0.495 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }

        if gain_db.abs() < 0.001 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }

        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * (freq_hz / sample_rate);
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();

        let (b0, b1, b2, a0, a1, a2) = match kind {
            FilterKind::Peaking => {
                let alpha = sin_w0 / (2.0 * q);
                (
                    1.0 + alpha * a,
                    -2.0 * cos_w0,
                    1.0 - alpha * a,
                    1.0 + alpha / a,
                    -2.0 * cos_w0,
                    1.0 - alpha / a,
                )
            }
            FilterKind::LowShelf => {
                let alpha = sin_w0 / 2.0 * ((a + 1.0 / a) * (1.0 / q - 1.0) + 2.0).max(0.001).sqrt();
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0),
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha),
                    (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0),
                    (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha,
                )
            }
            FilterKind::HighShelf => {
                let alpha = sin_w0 / 2.0 * ((a + 1.0 / a) * (1.0 / q - 1.0) + 2.0).max(0.001).sqrt();
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0),
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha),
                    (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos_w0),
                    (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha,
                )
            }
        };

        let inv_a0 = 1.0 / a0;
        self.b0 = b0 * inv_a0;
        self.b1 = b1 * inv_a0;
        self.b2 = b2 * inv_a0;
        self.a1 = a1 * inv_a0;
        self.a2 = a2 * inv_a0;
    }

    #[inline(always)]
    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        if !self.z1.is_finite() {
            self.z1 = 0.0;
        }
        if !self.z2.is_finite() {
            self.z2 = 0.0;
        }
        y
    }

    fn magnitude_squared(&self, w0: f64) -> f64 {
        let cos_w = w0.cos();
        let cos_2w = (2.0 * w0).cos();
        let sin_w = w0.sin();
        let sin_2w = (2.0 * w0).sin();

        let num_re = self.b0 + self.b1 * cos_w + self.b2 * cos_2w;
        let num_im = -self.b1 * sin_w - self.b2 * sin_2w;
        let den_re = 1.0 + self.a1 * cos_w + self.a2 * cos_2w;
        let den_im = -self.a1 * sin_w - self.a2 * sin_2w;

        let num = num_re * num_re + num_im * num_im;
        let den = (den_re * den_re + den_im * den_im).max(1e-18);
        num / den
    }
}

/// Real-time stereo multi-band graphic equalizer DSP with soft-knee anti-clipping limiter.
pub struct EqualizerDsp {
    sample_rate: f64,
    settings: EqSettings,
    preamp_linear: f64,
    left_filters: Vec<BiquadFilter>,
    right_filters: Vec<BiquadFilter>,
}

impl EqualizerDsp {
    pub fn new(sample_rate: f64, settings: EqSettings) -> Self {
        let mut dsp = Self {
            sample_rate,
            settings: settings.clone(),
            preamp_linear: 1.0,
            left_filters: Vec::new(),
            right_filters: Vec::new(),
        };
        dsp.update(settings, sample_rate);
        dsp
    }

    pub fn update(&mut self, mut settings: EqSettings, sample_rate: f64) {
        self.sample_rate = sample_rate;
        let target_len = settings.mode.frequencies().len();
        if settings.bands_db.len() != target_len {
            settings.bands_db = resample_band_gains(&settings.bands_db, target_len);
        }
        settings.preamp_db = settings.preamp_db.clamp(-12.0, 12.0);
        for g in &mut settings.bands_db {
            *g = g.clamp(-12.0, 12.0);
        }

        self.preamp_linear = 10.0_f64.powf(settings.preamp_db as f64 / 20.0);

        if self.left_filters.len() != target_len {
            self.left_filters.resize(target_len, BiquadFilter::identity());
            self.right_filters.resize(target_len, BiquadFilter::identity());
        }

        let freqs = settings.mode.frequencies();
        let q_mid = match settings.mode {
            EqMode::FiveBand => 0.9,
            EqMode::TenBand => 1.4142,
        };

        for (i, &freq) in freqs.iter().enumerate() {
            let kind = if i == 0 {
                FilterKind::LowShelf
            } else if i + 1 == freqs.len() {
                FilterKind::HighShelf
            } else {
                FilterKind::Peaking
            };
            let q = match kind {
                FilterKind::LowShelf | FilterKind::HighShelf => 0.7071,
                FilterKind::Peaking => q_mid,
            };
            let gain = settings.bands_db[i] as f64;
            self.left_filters[i].update_coefficients(kind, freq, sample_rate, q, gain);
            self.right_filters[i].update_coefficients(kind, freq, sample_rate, q, gain);
        }

        self.settings = settings;
    }

    pub fn update_sample_rate(&mut self, sample_rate: f64) {
        if (self.sample_rate - sample_rate).abs() > 1.0 {
            let current = self.settings.clone();
            self.update(current, sample_rate);
        }
    }

    /// Processes stereo interleaved samples in-place on the audio thread.
    #[inline]
    pub fn process_stereo_interleaved(&mut self, samples: &mut [f32]) {
        if !self.settings.enabled {
            return;
        }
        let preamp = self.preamp_linear;
        for frame in samples.chunks_exact_mut(2) {
            let mut l = (frame[0] as f64) * preamp;
            let mut r = (frame[1] as f64) * preamp;

            for f in &mut self.left_filters {
                l = f.process(l);
            }
            for f in &mut self.right_filters {
                r = f.process(r);
            }

            frame[0] = soft_limit(l) as f32;
            frame[1] = soft_limit(r) as f32;
        }
    }
}

/// Soft-knee anti-clipping limiter: transparent below 0.92, smooth saturation to 0.995 ceiling.
#[inline(always)]
fn soft_limit(x: f64) -> f64 {
    const THRESHOLD: f64 = 0.92;
    const HEADROOM: f64 = 0.075; // 0.92 + 0.075 = 0.995 max ceiling
    let abs_x = x.abs();
    if abs_x <= THRESHOLD {
        x
    } else {
        let excess = (abs_x - THRESHOLD) / HEADROOM;
        let compressed = THRESHOLD + HEADROOM * excess.tanh();
        compressed.copysign(x)
    }
}

/// Maps between 5-band and 10-band gain arrays smoothly.
pub fn resample_band_gains(src: &[f32], target_len: usize) -> Vec<f32> {
    if src.is_empty() {
        return vec![0.0; target_len];
    }
    if src.len() == target_len {
        return src.to_vec();
    }
    if target_len == 5 && src.len() == 10 {
        return vec![
            (src[0] + src[1]) * 0.5,
            (src[2] + src[3]) * 0.5,
            (src[4] + src[5]) * 0.5,
            (src[6] + src[7]) * 0.5,
            (src[8] + src[9]) * 0.5,
        ];
    }
    if target_len == 10 && src.len() == 5 {
        return vec![
            src[0],
            src[0] * 0.75 + src[1] * 0.25,
            src[1],
            src[1] * 0.5 + src[2] * 0.5,
            src[2],
            src[2] * 0.5 + src[3] * 0.5,
            src[3],
            src[3] * 0.5 + src[4] * 0.5,
            src[4],
            src[4],
        ];
    }
    vec![0.0; target_len]
}

/// Computes the true analytical dB frequency response curve across log-spaced 20 Hz..20 kHz.
pub fn compute_response_curve(settings: &EqSettings, sample_rate: f64, num_points: usize) -> Vec<f32> {
    if !settings.enabled {
        return vec![0.0; num_points];
    }
    let dsp = EqualizerDsp::new(sample_rate, settings.clone());
    let f_min = 20.0_f64;
    let f_max = 20000.0_f64;
    let mut out = Vec::with_capacity(num_points);

    for i in 0..num_points {
        let t = i as f64 / (num_points.saturating_sub(1).max(1) as f64);
        let freq = f_min * (f_max / f_min).powf(t);
        let w0 = 2.0 * PI * (freq / sample_rate);
        let mut mag_sq = 1.0;
        for f in &dsp.left_filters {
            mag_sq *= f.magnitude_squared(w0);
        }
        let db = settings.preamp_db as f64 + 10.0 * mag_sq.max(1e-12).log10();
        out.push(db as f32);
    }
    out
}
