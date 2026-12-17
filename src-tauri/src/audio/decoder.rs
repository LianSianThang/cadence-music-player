use std::fs::File;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder as SymphoniaDecoderTrait, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

#[cfg(windows)]
use crate::audio::mf_decoder::MfDecoder;

pub enum AudioDecoder {
    Symphonia(Box<SymphoniaAudioDecoder>),
    #[cfg(windows)]
    MediaFoundation(MfDecoder),
}

pub struct SymphoniaAudioDecoder {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn SymphoniaDecoderTrait>,
    track_id: u32,
    sample_rate: u32,
    duration_ms: u64,
    sample_buf: Option<SampleBuffer<f32>>,
}

impl SymphoniaAudioDecoder {
    pub fn open(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| format!("Cannot open file: {e}"))?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let probed = symphonia::default::get_probe()
            .format(
                &hint,
                mss,
                &FormatOptions {
                    enable_gapless: true,
                    ..Default::default()
                },
                &MetadataOptions::default(),
            )
            .map_err(|e| format!("Unsupported or invalid audio container: {e}"))?;

        let format = probed.format;
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| "No playable audio track found in file".to_string())?;

        let track_id = track.id;
        let sample_rate = track.codec_params.sample_rate.unwrap_or(44100);
        let duration_ms = match (track.codec_params.n_frames, track.codec_params.sample_rate) {
            (Some(frames), Some(sr)) if sr > 0 => ((frames as f64 / sr as f64) * 1000.0) as u64,
            _ => 0,
        };

        let decoder = symphonia::default::get_codecs()
            .make(&track.codec_params, &DecoderOptions::default())
            .map_err(|e| format!("Unsupported audio codec: {e}"))?;

        Ok(Self {
            format,
            decoder,
            track_id,
            sample_rate,
            duration_ms,
            sample_buf: None,
        })
    }

    pub fn seek(&mut self, position_ms: u64) -> Result<(), String> {
        let secs = position_ms / 1000;
        let frac = ((position_ms % 1000) as f64) / 1000.0;
        self.format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: Time::new(secs, frac),
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|e| format!("Seek failed: {e}"))?;
        self.decoder.reset();
        Ok(())
    }

    pub fn read_stereo_chunk(&mut self, out: &mut Vec<f32>) -> Result<bool, String> {
        out.clear();
        loop {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(SymphoniaError::IoError(ref e))
                    if e.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(false);
                }
                Err(SymphoniaError::ResetRequired) => {
                    self.decoder.reset();
                    continue;
                }
                Err(e) => {
                    return Err(format!("Demux error: {e}"));
                }
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            match self.decoder.decode(&packet) {
                Ok(audio_buf) => {
                    let spec = *audio_buf.spec();
                    let ch = spec.channels.count().max(1);
                    let capacity = audio_buf.capacity() as u64;

                    let need_new = match &self.sample_buf {
                        Some(sb) => sb.capacity() < audio_buf.frames() * ch,
                        None => true,
                    };
                    if need_new {
                        self.sample_buf = Some(SampleBuffer::<f32>::new(capacity, spec));
                    }

                    if let Some(sb) = &mut self.sample_buf {
                        sb.copy_interleaved_ref(audio_buf);
                        let samples = sb.samples();
                        if ch == 1 {
                            out.reserve(samples.len() * 2);
                            for &s in samples {
                                out.push(s);
                                out.push(s);
                            }
                        } else if ch == 2 {
                            out.extend_from_slice(samples);
                        } else {
                            let frames = samples.len() / ch;
                            out.reserve(frames * 2);
                            for f in 0..frames {
                                let base = f * ch;
                                out.push(samples[base]);
                                out.push(samples[base + 1]);
                            }
                        }
                        if !out.is_empty() {
                            return Ok(true);
                        }
                    }
                }
                Err(SymphoniaError::DecodeError(_)) => {
                    // Skip minor corrupt frame and continue
                    continue;
                }
                Err(SymphoniaError::IoError(_)) => return Ok(false),
                Err(e) => return Err(format!("Decode error: {e}")),
            }
        }
    }
}

impl AudioDecoder {
    pub fn open(path: &Path) -> Result<Self, String> {
        if !path.exists() {
            return Err(format!("File not found: {}", path.display()));
        }
        match SymphoniaAudioDecoder::open(path) {
            Ok(sym) => Ok(Self::Symphonia(Box::new(sym))),
            Err(sym_err) => {
                #[cfg(windows)]
                {
                    if let Ok(mf) = MfDecoder::open(path) {
                        return Ok(Self::MediaFoundation(mf));
                    }
                }
                Err(sym_err)
            }
        }
    }

    pub fn sample_rate(&self) -> u32 {
        match self {
            Self::Symphonia(s) => s.sample_rate,
            #[cfg(windows)]
            Self::MediaFoundation(m) => m.sample_rate(),
        }
    }

    pub fn duration_ms(&self) -> u64 {
        match self {
            Self::Symphonia(s) => s.duration_ms,
            #[cfg(windows)]
            Self::MediaFoundation(m) => m.duration_ms(),
        }
    }

    pub fn seek(&mut self, position_ms: u64) -> Result<(), String> {
        match self {
            Self::Symphonia(s) => s.seek(position_ms),
            #[cfg(windows)]
            Self::MediaFoundation(m) => m.seek(position_ms),
        }
    }

    pub fn read_stereo_chunk(&mut self, out: &mut Vec<f32>) -> Result<bool, String> {
        match self {
            Self::Symphonia(s) => s.read_stereo_chunk(out),
            #[cfg(windows)]
            Self::MediaFoundation(m) => m.read_stereo_chunk(out),
        }
    }
}
