use cadence_lib::audio::decoder::AudioDecoder;
use cadence_lib::audio::engine::AudioEngine;
use cadence_lib::audio::eq::{compute_response_curve, EqMode, EqSettings, EqualizerDsp};
use cadence_lib::db::models::Song;
use cadence_lib::db::queries;
use cadence_lib::db::Database;
use cadence_lib::desktop::power::SleepInhibitor;
use cadence_lib::scanner::scan_folder_sync;
use std::f32::consts::PI;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_dir(name: &str) -> PathBuf {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("cadence_test_{name}_{ts}"));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn write_test_wav(path: &PathBuf, sample_rate: u32, freq_hz: f32, duration_secs: f32) {
    let num_frames = (sample_rate as f32 * duration_secs) as u32;
    let channels: u16 = 2;
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
    let block_align = channels * (bits_per_sample / 8);
    let data_size = num_frames * block_align as u32;

    let mut f = File::create(path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data_size).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&1u16.to_le_bytes()).unwrap(); // PCM
    f.write_all(&channels.to_le_bytes()).unwrap();
    f.write_all(&sample_rate.to_le_bytes()).unwrap();
    f.write_all(&byte_rate.to_le_bytes()).unwrap();
    f.write_all(&block_align.to_le_bytes()).unwrap();
    f.write_all(&bits_per_sample.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&data_size.to_le_bytes()).unwrap();

    for i in 0..num_frames {
        let t = i as f32 / sample_rate as f32;
        let sample = (2.0 * PI * freq_hz * t).sin() * 0.5;
        let pcm = (sample * 32767.0) as i16;
        f.write_all(&pcm.to_le_bytes()).unwrap();
        f.write_all(&pcm.to_le_bytes()).unwrap();
    }
}

fn measure_rms(samples: &[f32]) -> f32 {
    let sum_sq: f64 = samples.iter().map(|&s| (s as f64) * (s as f64)).sum();
    (sum_sq / samples.len().max(1) as f64).sqrt() as f32
}

#[test]
fn test_real_biquad_eq_dsp_and_limiter() {
    let sr = 48000.0;
    let frames = 24000; // 0.5s
    let make_sine = |freq: f32, amp: f32| -> Vec<f32> {
        let mut buf = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let s = (2.0 * PI * freq * (i as f32 / sr as f32)).sin() * amp;
            buf.push(s);
            buf.push(s);
        }
        buf
    };

    // 1. Flat EQ should be unity gain
    let flat = EqSettings::default();
    let mut dsp = EqualizerDsp::new(sr, flat);
    let orig_62 = make_sine(62.0, 0.25);
    let mut proc_flat = orig_62.clone();
    dsp.process_stereo_interleaved(&mut proc_flat);
    let rms_in = measure_rms(&orig_62[frames..]);
    let rms_flat = measure_rms(&proc_flat[frames..]);
    let diff_flat_db = 20.0 * (rms_flat / rms_in).log10();
    assert!(diff_flat_db.abs() < 0.1, "Flat diff was {diff_flat_db}");

    // 2. 10-band +6 dB boost at 62 Hz (index 1)
    let mut bass_boost = EqSettings::default();
    bass_boost.bands_db[1] = 6.0;
    dsp.update(bass_boost.clone(), sr);
    let mut proc_bass = orig_62.clone();
    dsp.process_stereo_interleaved(&mut proc_bass);
    let rms_bass = measure_rms(&proc_bass[frames..]);
    let gain_bass_db = 20.0 * (rms_bass / rms_in).log10();
    assert!(
        (gain_bass_db - 6.0).abs() < 0.8,
        "Expected ~+6 dB at 62 Hz, got {gain_bass_db} dB"
    );

    // 3. 5-band +6 dB boost at 3600 Hz (index 3)
    let five_band = EqSettings {
        enabled: true,
        mode: EqMode::FiveBand,
        preamp_db: 0.0,
        bands_db: vec![0.0, 0.0, 0.0, 6.0, 0.0],
        active_preset: "Custom".to_string(),
    };
    let mut dsp5 = EqualizerDsp::new(sr, five_band.clone());
    let orig_3600 = make_sine(3600.0, 0.2);
    let mut proc_3600 = orig_3600.clone();
    dsp5.process_stereo_interleaved(&mut proc_3600);
    let gain_3600 = 20.0 * (measure_rms(&proc_3600[frames..]) / measure_rms(&orig_3600[frames..])).log10();
    assert!(
        (gain_3600 - 6.0).abs() < 0.8,
        "Expected ~+6 dB at 3600 Hz in 5-band, got {gain_3600} dB"
    );

    // 4. Anti-clipping limiter keeps extreme +12 dB preamp + +12 dB band boost strictly < 1.0
    let extreme = EqSettings {
        enabled: true,
        mode: EqMode::TenBand,
        preamp_db: 12.0,
        bands_db: vec![12.0; 10],
        active_preset: "Extreme".to_string(),
    };
    let mut dsp_ext = EqualizerDsp::new(sr, extreme.clone());
    let mut hot = make_sine(1000.0, 0.9);
    dsp_ext.process_stereo_interleaved(&mut hot);
    let max_sample = hot.iter().fold(0.0_f32, |a, &b| a.max(b.abs()));
    assert!(max_sample < 1.0, "Limiter failed: peak was {max_sample}");

    let curve = compute_response_curve(&bass_boost, sr, 64);
    assert_eq!(curve.len(), 64);
}

#[test]
fn test_audio_decoder_wav_seek_and_corrupted() {
    let dir = temp_dir("decoder");
    let wav_path = dir.join("tone.wav");
    write_test_wav(&wav_path, 44100, 440.0, 2.0);

    let mut dec = AudioDecoder::open(&wav_path).expect("should open valid WAV");
    assert_eq!(dec.sample_rate(), 44100);
    assert!(dec.duration_ms() >= 1950 && dec.duration_ms() <= 2050);

    let mut chunk = Vec::new();
    let got = dec.read_stereo_chunk(&mut chunk).expect("read chunk");
    assert!(got && !chunk.is_empty());

    dec.seek(1000).expect("seek to 1000ms should succeed");
    chunk.clear();
    let got2 = dec.read_stereo_chunk(&mut chunk).expect("read after seek");
    assert!(got2 && !chunk.is_empty());

    let corrupt_path = dir.join("broken.mp3");
    fs::write(&corrupt_path, b"not valid audio bytes at all 123456").unwrap();
    assert!(AudioDecoder::open(&corrupt_path).is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_database_migrations_playlists_eq_and_history() {
    let dir = temp_dir("db");
    let db = Database::open_in_memory(dir.join("art")).unwrap();

    // Built-in presets seeded
    let presets = db.with_conn(queries::get_eq_presets).unwrap();
    assert!(presets.len() >= 12);
    assert!(presets.iter().any(|p| p.name == "Flat" && p.is_builtin));
    assert!(presets.iter().any(|p| p.name == "Hip-Hop" && p.is_builtin));

    // Custom preset save, rename, delete
    let saved = db
        .with_conn(|c| queries::save_custom_eq_preset(c, "Late Night", "10band", -1.5, &[2.0; 10]))
        .unwrap();
    assert!(!saved.is_builtin);
    db.with_conn(|c| queries::rename_custom_eq_preset(c, saved.id, "Midnight"))
        .unwrap();
    db.with_conn(|c| queries::delete_custom_eq_preset(c, saved.id))
        .unwrap();

    // Folder + Songs + Playlists + Reorder
    let folder = db
        .with_conn(|c| queries::add_music_folder(c, "C:\\Music", "Music"))
        .unwrap();
    let s1 = db
        .with_conn(|c| {
            queries::upsert_song(
                c,
                &queries::UpsertSongInput {
                    folder_id: folder.id,
                    file_path: "C:\\Music\\a.mp3",
                    relative_dir: "",
                    file_name: "a.mp3",
                    format: "MP3",
                    title: "Alpha",
                    artist: "Artist A",
                    album: "Album 1",
                    album_artist: "",
                    track_number: Some(1),
                    disc_number: None,
                    year: Some(2024),
                    genre: None,
                    duration_ms: 180000,
                    bitrate_kbps: Some(320),
                    sample_rate: Some(44100),
                    channels: Some(2),
                    file_size: 1024,
                    modified_time: 100,
                    artwork_hash: None,
                    status: "ok",
                    status_detail: None,
                },
            )
        })
        .unwrap();
    let s2 = db
        .with_conn(|c| {
            queries::upsert_song(
                c,
                &queries::UpsertSongInput {
                    folder_id: folder.id,
                    file_path: "C:\\Music\\b.flac",
                    relative_dir: "Lossless",
                    file_name: "b.flac",
                    format: "FLAC",
                    title: "Beta",
                    artist: "Artist B",
                    album: "Album 2",
                    album_artist: "",
                    track_number: Some(2),
                    disc_number: None,
                    year: Some(2024),
                    genre: None,
                    duration_ms: 210000,
                    bitrate_kbps: None,
                    sample_rate: Some(96000),
                    channels: Some(2),
                    file_size: 2048,
                    modified_time: 100,
                    artwork_hash: None,
                    status: "ok",
                    status_detail: None,
                },
            )
        })
        .unwrap();

    let pl = db
        .with_conn(|c| queries::create_playlist(c, "Roadtrip", None, &db.artwork_dir))
        .unwrap();
    db.with_conn_mut(|c| queries::add_songs_to_playlist(c, pl.id, &[s1, s2]))
        .unwrap();
    let items = db
        .with_conn(|c| queries::get_playlist_songs(c, pl.id, &db.artwork_dir))
        .unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0].song.id, s1);

    // Reorder: swap s2 before s1
    db.with_conn_mut(|c| queries::reorder_playlist_songs(c, pl.id, &[items[1].entry_id, items[0].entry_id]))
        .unwrap();
    let reordered = db
        .with_conn(|c| queries::get_playlist_songs(c, pl.id, &db.artwork_dir))
        .unwrap();
    assert_eq!(reordered[0].song.id, s2);
    assert_eq!(reordered[1].song.id, s1);

    // History recording
    db.with_conn(|c| queries::record_song_played(c, s2, 5000))
        .unwrap();
    let hist = db
        .with_conn(|c| queries::get_playback_history(c, 10, &db.artwork_dir))
        .unwrap();
    assert_eq!(hist.len(), 1);
    assert_eq!(hist[0].song.id, s2);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_scanner_hierarchy_incremental_missing_and_readonly() {
    let dir = temp_dir("scanner");
    let music_root = dir.join("Music");
    let pop_dir = music_root.join("Pop");
    let rock_dir = music_root.join("Rock").join("90s");
    fs::create_dir_all(&pop_dir).unwrap();
    fs::create_dir_all(&rock_dir).unwrap();

    let song1 = pop_dir.join("Song 01.wav");
    let song2 = rock_dir.join("Song 02.wav");
    let corrupt = music_root.join("Corrupt.mp3");
    write_test_wav(&song1, 44100, 440.0, 0.5);
    write_test_wav(&song2, 44100, 523.25, 0.5);
    fs::write(&corrupt, b"corrupt audio").unwrap();

    let orig_bytes = fs::read(&song1).unwrap();
    let orig_mtime = fs::metadata(&song1).unwrap().modified().unwrap();

    let db = Database::open_in_memory(dir.join("art")).unwrap();
    let norm_root = cadence_lib::scanner::normalize_windows_path(&music_root);
    let folder = db
        .with_conn(|c| queries::add_music_folder(c, &norm_root, "Music"))
        .unwrap();

    // First scan
    let sum1 = scan_folder_sync(&db, &folder, true, None, |_| {}).unwrap();
    assert_eq!(sum1.added, 3);
    assert_eq!(sum1.issues, 1);

    // Verify original file untouched
    assert_eq!(fs::read(&song1).unwrap(), orig_bytes);
    assert_eq!(fs::metadata(&song1).unwrap().modified().unwrap(), orig_mtime);

    // Verify folder hierarchy preserved
    let tree = db.with_conn(queries::get_folder_tree).unwrap();
    assert_eq!(tree.len(), 1);
    assert_eq!(tree[0].song_count, 3);

    // Second scan skips unchanged files
    let sum2 = scan_folder_sync(&db, &folder, true, None, |_| {}).unwrap();
    assert_eq!(sum2.skipped, 3);
    assert_eq!(sum2.added, 0);

    // Delete song2 -> detected as missing on third scan
    fs::remove_file(&song2).unwrap();
    let sum3 = scan_folder_sync(&db, &folder, true, None, |_| {}).unwrap();
    assert_eq!(sum3.missing, 1);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_sleep_inhibitor_lifecycle() {
    let inhibitor = SleepInhibitor::new(true);
    assert!(inhibitor.is_enabled());
    assert!(!inhibitor.is_active());

    // Playing activates sleep prevention
    inhibitor.on_playback_state(true);
    assert!(inhibitor.is_active());

    // Pausing releases it immediately
    inhibitor.on_playback_state(false);
    assert!(!inhibitor.is_active());

    // Disabling while playing releases it immediately
    inhibitor.on_playback_state(true);
    assert!(inhibitor.is_active());
    inhibitor.set_enabled(false, true);
    assert!(!inhibitor.is_active());
}

#[test]
fn test_sleep_timer_minutes_and_songs() {
    let engine = AudioEngine::new_headless_for_test(0.75, false, true, EqSettings::default(), |_| {});

    // Minutes timer setup and cancel
    let st_min = engine.set_sleep_timer_minutes(15);
    assert!(st_min.active);
    assert_eq!(st_min.mode, "minutes");
    assert_eq!(st_min.target_value, 15);
    assert!(st_min.remaining_secs >= 14 * 60 && st_min.remaining_secs <= 15 * 60);

    let cancelled = engine.cancel_sleep_timer();
    assert!(!cancelled.active);
    assert_eq!(cancelled.mode, "off");

    // Song-count timer setup, countdown, and trigger
    let dummy_song = |id: i64| Song {
        id,
        folder_id: 1,
        file_path: format!("C:\\nonexistent\\song_{id}.wav"),
        relative_dir: String::new(),
        file_name: format!("song_{id}.wav"),
        format: "WAV".to_string(),
        title: format!("Song {id}"),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: String::new(),
        artist_id: None,
        album_id: None,
        track_number: Some(id),
        disc_number: None,
        year: None,
        genre: None,
        duration_ms: 10000,
        bitrate_kbps: None,
        sample_rate: Some(44100),
        channels: Some(2),
        file_size: 1000,
        modified_time: 0,
        artwork_hash: None,
        artwork_path: None,
        status: "ok".to_string(),
        status_detail: None,
        play_count: 0,
        last_played_at: None,
        date_added: 0,
    };

    engine.restore_session(vec![dummy_song(1), dummy_song(2)], Some(1), 0, false, "off".to_string());
    let st_songs = engine.set_sleep_timer_songs(2);
    assert!(st_songs.active);
    assert_eq!(st_songs.mode, "songs");
    assert_eq!(st_songs.remaining_songs, 2);

    // First song finishes -> 1 remaining, not triggered yet
    engine.simulate_track_end_for_test();
    let mid = engine.get_sleep_timer();
    assert!(mid.active);
    assert_eq!(mid.remaining_songs, 1);
    assert!(!mid.triggered);

    // Second song finishes -> triggers sleep mode & pauses playback
    engine.simulate_track_end_for_test();
    let done = engine.get_sleep_timer();
    assert!(!done.active);
    assert!(done.triggered);
    assert!(done.triggered_reason.as_deref().unwrap_or("").contains("2 songs"));
    assert_eq!(engine.get_snapshot().status, "paused");

    let dismissed = engine.dismiss_sleep_timer_triggered();
    assert!(!dismissed.triggered);
}

#[test]
fn test_queue_shuffle_repeat_and_order_jump() {
    let engine = AudioEngine::new_headless_for_test(0.75, false, true, EqSettings::default(), |_| {});
    let make_song = |id: i64| Song {
        id,
        folder_id: 1,
        file_path: format!("C:\\nonexistent\\track_{id}.wav"),
        relative_dir: String::new(),
        file_name: format!("track_{id}.wav"),
        format: "WAV".to_string(),
        title: format!("Track {id}"),
        artist: "Artist".to_string(),
        album: "Album".to_string(),
        album_artist: String::new(),
        artist_id: None,
        album_id: None,
        track_number: Some(id),
        disc_number: None,
        year: None,
        genre: None,
        duration_ms: 12000,
        bitrate_kbps: None,
        sample_rate: Some(44100),
        channels: Some(2),
        file_size: 1000,
        modified_time: 0,
        artwork_hash: None,
        artwork_path: None,
        status: "ok".to_string(),
        status_detail: None,
        play_count: 0,
        last_played_at: None,
        date_added: 0,
    };

    let songs: Vec<Song> = (1..=6).map(make_song).collect();
    engine.restore_session(songs, Some(3), 0, false, "off".to_string());

    let snap0 = engine.get_snapshot();
    assert_eq!(snap0.play_order, vec![0, 1, 2, 3, 4, 5]);
    assert_eq!(snap0.order_pos, Some(2));
    assert_eq!(snap0.current_song.as_ref().map(|s| s.id), Some(3));

    // Enabling shuffle keeps current track (index 2 -> id 3) at order_pos 0
    engine.set_shuffle(true);
    let snap_shuf = engine.get_snapshot();
    assert!(snap_shuf.shuffle);
    assert_eq!(snap_shuf.order_pos, Some(0));
    assert_eq!(snap_shuf.play_order[0], 2);
    assert_eq!(snap_shuf.current_song.as_ref().map(|s| s.id), Some(3));
    assert_eq!(snap_shuf.play_order.len(), 6);

    // Jumping to order_pos 3 preserves the shuffled play_order
    let saved_order = snap_shuf.play_order.clone();
    engine.jump_to_order_pos(3).unwrap();
    let snap_jumped = engine.get_snapshot();
    assert_eq!(snap_jumped.play_order, saved_order);
    assert_eq!(snap_jumped.order_pos, Some(3));
    assert_eq!(snap_jumped.queue_index, Some(saved_order[3]));

    // Disabling shuffle restores sequential order while pointing at the active track
    engine.set_shuffle(false);
    let snap_unshuf = engine.get_snapshot();
    assert!(!snap_unshuf.shuffle);
    assert_eq!(snap_unshuf.play_order, vec![0, 1, 2, 3, 4, 5]);
    assert_eq!(snap_unshuf.order_pos, Some(saved_order[3]));
}

#[test]
fn test_lyrics_lrc_parsing_and_sidecar_lookup() {
    use cadence_lib::scanner::lyrics::{load_lyrics_for_song, parse_lyrics_text};
    use std::fs;

    // 1. Synced LRC parsing with headers, offset, multi-timestamps, enhanced tags, sorting
    let sample_lrc = "\
[ti:Sunflower]
[ar:Moe Htet]
[offset:500]
[00:10.00][00:20.50]Repeated chorus
[00:05.00]Hello <00:05.40>world
[00:01.20]Intro line
";
    let (synced, lines) = parse_lyrics_text(sample_lrc);
    assert!(synced);
    assert_eq!(lines.len(), 4);
    assert_eq!(lines[0].time_ms, Some(1_700));
    assert_eq!(lines[0].text, "Intro line");
    assert_eq!(lines[1].time_ms, Some(5_500));
    assert_eq!(lines[1].text, "Hello world");
    assert_eq!(lines[2].time_ms, Some(10_500));
    assert_eq!(lines[2].text, "Repeated chorus");
    assert_eq!(lines[3].time_ms, Some(21_000));
    assert_eq!(lines[3].text, "Repeated chorus");

    // 2. Plain unsynced fallback
    let (plain_synced, plain_lines) = parse_lyrics_text("\nFirst line\n\n\n\nSecond line\n\n");
    assert!(!plain_synced);
    assert_eq!(plain_lines.len(), 3);
    assert_eq!(plain_lines[0].text, "First line");
    assert_eq!(plain_lines[1].text, "");
    assert_eq!(plain_lines[2].text, "Second line");

    // 3. Sidecar .lrc in same folder and in lyrics/ subfolder
    let tmp = temp_dir("lyrics_lookup");
    let song_same = tmp.join("Sunflower.mp3");
    fs::write(&song_same, b"fake").unwrap();
    let lrc_same = tmp.join("Sunflower.lrc");
    fs::write(&lrc_same, "[00:02.00]Same folder lyric\n").unwrap();

    let found_same = load_lyrics_for_song(&song_same, "Sunflower", "Moe Htet");
    assert!(found_same.found);
    assert!(found_same.synced);
    assert_eq!(found_same.source.as_deref(), Some("lrc"));
    assert_eq!(found_same.lines[0].text, "Same folder lyric");

    let lyrics_dir = tmp.join("lyrics");
    fs::create_dir_all(&lyrics_dir).unwrap();
    let song_sub = tmp.join("NightDrive.mp3");
    fs::write(&song_sub, b"fake").unwrap();
    fs::write(lyrics_dir.join("NightDrive.txt"), "Line A\nLine B\n").unwrap();

    let found_sub = load_lyrics_for_song(&song_sub, "Night Drive", "Artist");
    assert!(found_sub.found);
    assert!(!found_sub.synced);
    assert_eq!(found_sub.source.as_deref(), Some("txt"));
    assert_eq!(found_sub.lines.len(), 2);

    // 4. Singular `lyric/` subfolder + `_private` suffix (synced & plain UTF-8 Myanmar text)
    let lyric_singular_dir = tmp.join("lyric");
    fs::create_dir_all(&lyric_singular_dir).unwrap();
    let song_priv_synced = tmp.join("TrackOne(MP3_160K).mp3");
    fs::write(&song_priv_synced, b"fake").unwrap();
    fs::write(
        lyric_singular_dir.join("TrackOne(MP3_160K)_private.lrc"),
        "[00:01.00]Synced private line\n",
    )
    .unwrap();
    let found_priv_synced = load_lyrics_for_song(&song_priv_synced, "Track One", "Artist");
    assert!(found_priv_synced.found);
    assert!(found_priv_synced.synced);
    assert_eq!(found_priv_synced.source.as_deref(), Some("lrc"));
    assert_eq!(found_priv_synced.lines[0].text, "Synced private line");

    let song_priv_mm = tmp.join("Adjustor - Thay Ma Lo Pal.mp3");
    fs::write(&song_priv_mm, b"fake").unwrap();
    fs::write(
        lyric_singular_dir.join("Adjustor - Thay Ma Lo Pal_private.lrc"),
        "ဟောင်းနွမ်းသွားတဲ့ မင်းရဲ့ဓာတ်ပုံလေးဟာ\nကိုယ့်ပိုက်ဆံအိတ်ထဲ အရင်လိုပါ\n",
    )
    .unwrap();
    let found_priv_mm = load_lyrics_for_song(&song_priv_mm, "Thay Ma Lo Pal", "Adjustor");
    assert!(found_priv_mm.found);
    assert!(!found_priv_mm.synced);
    assert_eq!(found_priv_mm.source.as_deref(), Some("lrc"));
    assert_eq!(found_priv_mm.lines.len(), 2);
    assert_eq!(
        found_priv_mm.lines[0].text,
        "ဟောင်းနွမ်းသွားတဲ့ မင်းရဲ့ဓာတ်ပုံလေးဟာ"
    );

    let _ = fs::remove_dir_all(&tmp);
}
