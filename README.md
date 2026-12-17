# Cadence — Local Music Player

A lightweight, offline desktop MP3 & lossless audio player built with **Tauri 2, React + TypeScript, Tailwind CSS, Zustand, SQLite, and a native Rust audio & DSP engine**.

## Highlights
- **Folder-Based Local Library**: Multi-folder recursive scanning preserving directory hierarchy, incremental re-scans, moved/missing/corrupted/unsupported detection, and SHA-256 deduplicated artwork caching. Never modifies original music files.
- **Native Rust Audio Engine**: Multi-format decoding (`MP3`, `FLAC`, `WAV`, `AAC`/`M4A`, `OGG`, `OPUS`, `WMA`, `AIFF`), cubic-Hermite resampling, gapless transitions, de-click ramps, and live output device switching.
- **Real 5/10-Band Biquad Graphic Equalizer**: 64-bit Direct Form II Transposed biquad filters with `-12..+12 dB` preamp, soft-knee anti-clipping limiter, analytical frequency response curve, live FFT spectrum visualizer, 12 built-in presets, and custom profile management.
- **Desktop & Power Features**:
  - **Floating Desktop Widget**: Closing the main window transitions into a frameless always-on-top widget; clicking `X` on the widget closes Cadence cleanly.
  - **Sleep Mode Timer**: Auto-pause after a chosen number of **minutes** or **songs** with live countdown & "Sleep Mode Triggered" banner.
  - **Idle Sleep Bypass**: Prevents idle sleep during active playback while allowing the screen to turn off (`PowerCreateRequest` + Away Mode on Windows, `caffeinate` on macOS).
  - **Windows Lock Screen & Quick Settings (SMTC)** + global media keys + system tray controls.

## Development & Building

```bash
npm install
npm run tauri dev
```

Production desktop build:

```bash
npm run tauri build
```

## macOS Universal Builds (CircleCI)

This repository includes [`.circleci/config.yml`](.circleci/config.yml) configured to compile a Universal macOS `.app` and `.dmg` (`aarch64-apple-darwin` + `x86_64-apple-darwin`) on pushes to `main` and store them under CircleCI job Artifacts.
