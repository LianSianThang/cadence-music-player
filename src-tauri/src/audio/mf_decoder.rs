#[cfg(windows)]
mod win_mf {
    use std::path::Path;
    use windows::core::{GUID, HSTRING};
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::Media::MediaFoundation::{
        IMFMediaType, IMFSample, IMFSourceReader, MFAudioFormat_Float, MFCreateMediaType,
        MFCreateSourceReaderFromURL, MFMediaType_Audio, MFStartup, MFSTARTUP_NOSOCKET,
        MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_MAJOR_TYPE,
        MF_MT_SUBTYPE, MF_PD_DURATION, MF_SOURCE_READERF_ENDOFSTREAM,
        MF_SOURCE_READER_FIRST_AUDIO_STREAM, MF_SOURCE_READER_MEDIASOURCE, MF_VERSION,
    };
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    pub struct MfDecoder {
        reader: IMFSourceReader,
        sample_rate: u32,
        channels: u32,
        duration_ms: u64,
        eof: bool,
    }

    impl MfDecoder {
        pub fn open(path: &Path) -> Result<Self, String> {
            unsafe {
                let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
                if hr.is_err() && hr != RPC_E_CHANGED_MODE {
                    return Err(format!("COM init failed: {hr:?}"));
                }
                MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET)
                    .map_err(|e| format!("MFStartup failed: {e}"))?;

                let url = HSTRING::from(path.to_string_lossy().as_ref());
                let reader: IMFSourceReader = MFCreateSourceReaderFromURL(&url, None)
                    .map_err(|e| format!("Media Foundation cannot open file: {e}"))?;

                let partial_type: IMFMediaType =
                    MFCreateMediaType().map_err(|e| format!("MFCreateMediaType failed: {e}"))?;
                partial_type
                    .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)
                    .map_err(|e| format!("SetGUID major failed: {e}"))?;
                partial_type
                    .SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)
                    .map_err(|e| format!("SetGUID subtype failed: {e}"))?;

                reader
                    .SetCurrentMediaType(
                        MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32,
                        None,
                        &partial_type,
                    )
                    .map_err(|e| format!("Unsupported audio codec for Media Foundation: {e}"))?;

                let actual_type = reader
                    .GetCurrentMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32)
                    .map_err(|e| format!("GetCurrentMediaType failed: {e}"))?;

                let sample_rate = actual_type
                    .GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)
                    .unwrap_or(44100);
                let channels = actual_type
                    .GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS)
                    .unwrap_or(2);

                let duration_ms = reader
                    .GetPresentationAttribute(
                        MF_SOURCE_READER_MEDIASOURCE.0 as u32,
                        &MF_PD_DURATION,
                    )
                    .ok()
                    .and_then(|pv| u64::try_from(&pv).ok())
                    .map(|hns| hns / 10_000)
                    .unwrap_or(0);

                Ok(Self {
                    reader,
                    sample_rate,
                    channels: channels.max(1),
                    duration_ms,
                    eof: false,
                })
            }
        }

        pub fn sample_rate(&self) -> u32 {
            self.sample_rate
        }

        pub fn duration_ms(&self) -> u64 {
            self.duration_ms
        }

        pub fn seek(&mut self, position_ms: u64) -> Result<(), String> {
            unsafe {
                let hns = (position_ms as i64).saturating_mul(10_000);
                let pv = PROPVARIANT::from(hns);
                self.reader
                    .SetCurrentPosition(&GUID::zeroed(), &pv)
                    .map_err(|e| format!("MF seek failed: {e}"))?;
                self.eof = false;
                Ok(())
            }
        }

        pub fn read_stereo_chunk(&mut self, out: &mut Vec<f32>) -> Result<bool, String> {
            out.clear();
            if self.eof {
                return Ok(false);
            }
            unsafe {
                loop {
                    let mut flags = 0u32;
                    let mut sample_opt: Option<IMFSample> = None;
                    self.reader
                        .ReadSample(
                            MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32,
                            0,
                            None,
                            Some(&mut flags),
                            None,
                            Some(&mut sample_opt),
                        )
                        .map_err(|e| format!("MF ReadSample failed: {e}"))?;

                    if (flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32) != 0 {
                        self.eof = true;
                        return Ok(false);
                    }

                    if let Some(sample) = sample_opt {
                        let buffer = sample
                            .ConvertToContiguousBuffer()
                            .map_err(|e| format!("MF buffer error: {e}"))?;
                        let mut ptr: *mut u8 = std::ptr::null_mut();
                        let mut len = 0u32;
                        buffer
                            .Lock(&mut ptr, None, Some(&mut len))
                            .map_err(|e| format!("MF lock error: {e}"))?;

                        let float_count = (len as usize) / std::mem::size_of::<f32>();
                        let slice = std::slice::from_raw_parts(ptr as *const f32, float_count);
                        let ch = self.channels as usize;

                        if ch == 1 {
                            out.reserve(float_count * 2);
                            for &s in slice {
                                out.push(s);
                                out.push(s);
                            }
                        } else if ch == 2 {
                            out.extend_from_slice(slice);
                        } else {
                            let frames = float_count / ch;
                            out.reserve(frames * 2);
                            for f in 0..frames {
                                let base = f * ch;
                                out.push(slice[base]);
                                out.push(slice[base + 1]);
                            }
                        }

                        let _ = buffer.Unlock();
                        if !out.is_empty() {
                            return Ok(true);
                        }
                    }
                }
            }
        }
    }
}

#[cfg(windows)]
pub use win_mf::MfDecoder;
