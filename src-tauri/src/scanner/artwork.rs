use crate::db::models::ArtworkCacheStats;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::Path;

const MAX_ARTWORK_DIM: u32 = 512;

/// Stores embedded artwork bytes in an application-managed cache deduplicated by SHA-256 hash.
/// Never touches original music files.
pub fn cache_artwork_bytes(artwork_dir: &Path, raw_bytes: &[u8]) -> Option<String> {
    if raw_bytes.is_empty() {
        return None;
    }

    let mut hasher = Sha256::new();
    hasher.update(raw_bytes);
    let hash = hex::encode(hasher.finalize());
    let target_path = artwork_dir.join(format!("{hash}.jpg"));

    if target_path.exists() {
        return Some(hash);
    }

    if fs::create_dir_all(artwork_dir).is_err() {
        return None;
    }

    let decoded = image::load_from_memory(raw_bytes).ok()?;
    let resized = if decoded.width() > MAX_ARTWORK_DIM || decoded.height() > MAX_ARTWORK_DIM {
        decoded.resize(MAX_ARTWORK_DIM, MAX_ARTWORK_DIM, FilterType::Triangle)
    } else {
        decoded
    };
    let rgb = resized.to_rgb8();

    let tmp_path = artwork_dir.join(format!("{hash}.tmp"));
    {
        let file = File::create(&tmp_path).ok()?;
        let mut writer = BufWriter::new(file);
        let encoder = JpegEncoder::new_with_quality(&mut writer, 88);
        if rgb.write_with_encoder(encoder).is_err() {
            let _ = fs::remove_file(&tmp_path);
            return None;
        }
    }

    if fs::rename(&tmp_path, &target_path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return None;
    }

    Some(hash)
}

pub fn get_artwork_cache_stats(artwork_dir: &Path) -> ArtworkCacheStats {
    let mut file_count = 0usize;
    let mut total_bytes = 0u64;
    if let Ok(entries) = fs::read_dir(artwork_dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    file_count += 1;
                    total_bytes += meta.len();
                }
            }
        }
    }
    ArtworkCacheStats {
        file_count,
        total_bytes,
    }
}

pub fn clear_artwork_cache(artwork_dir: &Path) -> Result<usize, String> {
    let mut removed = 0usize;
    if let Ok(entries) = fs::read_dir(artwork_dir) {
        for entry in entries.flatten() {
            if entry.path().is_file() && fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}
