# DESIGN.md — Desktop & Web Music Player

## 1. Visual Direction & Mood
- **Vibe:** Tactile, dark-first audio workspace with album-art-driven warmth and zero visual clutter.
- **Hierarchy:** Keep cover art, active track title, and the transport bar immediately scannable; push playlists, lyrics, and EQ controls into collapsible panels.
- **Motion:** Snappy, hardware-like transitions (`120ms–220ms` ease-out); subtle equalizer/waveform pulses only while actively playing.

## 2. Color System (Dark-First + Dynamic Accent)
- **Canvas (`bg-canvas`):** `#0E0F12` (primary app background)
- **Surface (`bg-surface`):** `#16181D` (sidebar, queue rail, cards)
- **Elevated Surface (`bg-elevated`):** `#1F232B` (active rows, hover states, popovers)
- **Transport Dock (`bg-dock`):** `#121419` with `1px` top border `#262A34` and subtle backdrop blur
- **Text Primary:** `#F3F5F8`
- **Text Secondary:** `#9AA2B1`
- **Text Muted:** `#666E7D`
- **Accent (`accent-primary`):** `#FF5A36` (default fallback; optionally tinted from dominant cover-art hue with contrast guard `>= 4.5:1`)
- **Semantic:** Playing/Active `#34D399`, Warning/Buffering `#FBBF24`, Error/Unavailable `#F87171`

## 3. Typography
- **UI & Track Metadata:** `Inter`, `SF Pro Text`, system sans (`tabular-nums` on all timers, durations, BPM, and track indices).
- **Editorial / Album Headings:** `Plus Jakarta Sans` or `Inter` tight-tracked (`-0.02em`).
- **Scale:**
  - Now Playing Title: `20px–24px` (semibold)
  - Section Headers: `14px–16px` (semibold, uppercase/tracked `0.06em` for micro-labels)
  - Track Rows & Controls: `13px–14px` (medium/regular)
  - Timestamps & Bitrate Badges: `11px–12px` (`tabular-nums`)

## 4. Layout & Spatial Architecture
- **Desktop Shell (3-Pane + Dock):**
  - **Left Rail (`220px–260px`):** Library, Playlists, Local Folders, Smart Tags.
  - **Main Stage (`1fr`):** Playlist/album header, sortable track table, waveform/lyrics toggle.
  - **Right Queue Rail (`280px–340px`, collapsible):** Up Next, History, Context actions.
  - **Bottom Transport Bar (`84px–96px`, fixed):** Left (cover + title/artist + like), Center (shuffle/prev/play/next/repeat + scrubber), Right (queue, lyrics, EQ, volume, output device).
- **Responsive Collapse:** `< 1024px` folds queue into a drawer; `< 680px` switches to a mini-player bar above bottom nav.

## 5. Spacing, Radii & Borders
- **Base Unit:** `4px` spacing grid; row height `48px–56px` for tracks, `40px` for nav items.
- **Border Radii:**
  - Album Cover (list/dock): `6px–8px`
  - Hero Artwork: `12px–16px`
  - Buttons / Chips / Popovers: `8px–10px`
  - Play / Transport Pill: `9999px`
- **Borders & Elevation:** Prefer `1px solid rgba(255, 255, 255, 0.06)` dividers over heavy drop shadows.

## 6. Core Components & States
- **Track Row:** Default, Hover (reveal play icon + quick actions), Active/Playing (accent title + animated bars), Selected (multi-select tint), Disabled (dimmed + tooltip).
- **Scrubber & Volume Sliders:** Thin `4px` track, expands to `6px` on hover; keyboard-accessible (`Left/Right` seek `5s`, `Shift` for `15s`, `M` mute).
- **Transport Controls:** `40px–48px` primary play button with clear focus rings (`2px` accent offset) and aria-pressed states for Shuffle/Repeat.
- **Lyrics & Visualizer View:** Centered line-by-line focus with click-to-seek; respect `prefers-reduced-motion` by freezing canvas animations.

## 7. Audio & UX Guardrails
- Never clip or jump volume on track switch; apply short crossfade/de-click ramps (`15ms–50ms`).
- Show lossless/sample-rate badges (`FLAC`, `24-bit/96kHz`) discreetly without crowding the title.
- Keep drag-and-drop reorder targets obvious with a single horizontal insertion line.
