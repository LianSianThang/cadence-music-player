import { useRef, useState } from "react";
import {
  AlignLeft,
  ListMusic,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useEqStore } from "../store/useEqStore";
import { useUiStore } from "../store/useUiStore";
import { api } from "../lib/tauri";
import { ArtworkImage } from "./ArtworkImage";
import { SleepTimerPopover, formatSleepClock } from "./SleepTimerPopover";
import { formatAudioBadge, formatDuration } from "../lib/format";

export function TransportDock() {
  const currentSong = usePlayerStore((s) => s.currentSong);
  const status = usePlayerStore((s) => s.status);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const eqEnabled = useEqStore((s) => s.settings.enabled);
  const activePreset = useEqStore((s) => s.settings.activePreset);
  const sleepTimer = usePlayerStore((s) => s.sleepTimer);

  const activeTab = useUiStore((s) => s.activeTab);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const queueOpen = useUiStore((s) => s.queueOpen);
  const toggleQueue = useUiStore((s) => s.toggleQueue);
  const lyricsOverlayOpen = useUiStore((s) => s.lyricsOverlayOpen);
  const toggleLyricsOverlay = useUiStore((s) => s.toggleLyricsOverlay);
  const setCompactMode = useUiStore((s) => s.setCompactMode);

  const [scrubPreviewMs, setScrubPreviewMs] = useState<number | null>(null);
  const [sleepOpen, setSleepOpen] = useState(false);
  const seekTrackRef = useRef<HTMLDivElement>(null);
  const volTrackRef = useRef<HTMLDivElement>(null);

  const effectivePos = scrubPreviewMs ?? positionMs;
  const progressPct = durationMs > 0 ? Math.min(100, (effectivePos / durationMs) * 100) : 0;
  const volPct = muted ? 0 : volume * 100;

  const handleSeekPointer = (clientX: number, commit: boolean) => {
    const el = seekTrackRef.current;
    if (!el || durationMs <= 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetMs = Math.round(ratio * durationMs);
    if (commit) {
      setScrubPreviewMs(null);
      void seek(targetMs);
    } else {
      setScrubPreviewMs(targetMs);
    }
  };

  const handleVolPointer = (clientX: number) => {
    const el = volTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    void setVolume(ratio);
  };

  return (
    <footer
      aria-label="Playback transport dock"
      className="h-[88px] shrink-0 bg-[var(--bg-dock)] backdrop-blur-md border-t border-[var(--border-dock)] px-4 grid grid-cols-[minmax(220px,1fr)_minmax(340px,1.5fr)_minmax(220px,1fr)] items-center gap-4 z-30"
    >
      {/* Left: Cover + Track Info + Format Badge */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setActiveTab(activeTab === "now-playing" ? "library" : "now-playing")}
          className="group relative shrink-0 rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          title="Open Now Playing"
        >
          <ArtworkImage
            path={currentSong?.artworkPath}
            sizeClass="w-12 h-12"
            radiusClass="rounded-[6px]"
            iconSize={20}
          />
          <span className="absolute inset-0 rounded-[6px] bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white cadence-transition">
            <Maximize2 size={14} />
          </span>
        </button>

        {currentSong ? (
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setActiveTab("now-playing")}
              className="block text-left w-full text-[13.5px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate cadence-transition"
            >
              {currentSong.title}
            </button>
            <div className="flex items-center gap-2 min-w-0 mt-0.5">
              <span className="text-[12px] text-[var(--text-secondary)] truncate">
                {currentSong.artist}
              </span>
              <span className="shrink-0 px-1.5 py-[1px] rounded-[5px] text-[10px] font-medium tabular-nums bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                {formatAudioBadge(
                  currentSong.format,
                  currentSong.sampleRate,
                  currentSong.bitrateKbps,
                )}
              </span>
            </div>
          </div>
        ) : (
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--text-secondary)]">
              Nothing playing
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              Select a track to start listening
            </div>
          </div>
        )}
      </div>

      {/* Center: Transport Controls + Scrubber */}
      <div className="flex flex-col items-center justify-center gap-1.5 max-w-[560px] w-full mx-auto">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleShuffle()}
            aria-pressed={shuffle}
            title="Shuffle (S)"
            className={`p-1.5 rounded-[8px] cadence-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
              shuffle
                ? "text-[var(--accent-primary)] bg-[var(--accent-soft)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            <Shuffle size={15} />
          </button>

          <button
            type="button"
            onClick={() => void previous()}
            title="Previous Track"
            className="p-1.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <SkipBack size={18} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={() => void togglePlayPause()}
            disabled={!currentSong}
            aria-label={status === "playing" ? "Pause" : "Play"}
            className="w-11 h-11 rounded-full flex items-center justify-center bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:brightness-110 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cadence-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-dock)]"
          >
            {status === "playing" ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" className="ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void next()}
            title="Next Track"
            className="p-1.5 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <SkipForward size={18} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={() => void cycleRepeat()}
            aria-pressed={repeatMode !== "off"}
            title={`Repeat: ${repeatMode.toUpperCase()} (R)`}
            className={`p-1.5 rounded-[8px] cadence-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
              repeatMode !== "off"
                ? "text-[var(--accent-primary)] bg-[var(--accent-soft)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            {repeatMode === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>

        <div className="w-full flex items-center gap-2.5">
          <span className="text-[11px] tabular-nums text-[var(--text-muted)] w-10 text-right">
            {formatDuration(effectivePos)}
          </span>
          <div
            ref={seekTrackRef}
            role="slider"
            tabIndex={0}
            aria-label="Seek position"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={effectivePos}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handleSeekPointer(e.clientX, false);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) {
                handleSeekPointer(e.clientX, false);
              }
            }}
            onPointerUp={(e) => {
              handleSeekPointer(e.clientX, true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                void seek(Math.min(durationMs, positionMs + (e.shiftKey ? 15000 : 5000)));
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                void seek(Math.max(0, positionMs - (e.shiftKey ? 15000 : 5000)));
              }
            }}
            className="cadence-slider flex-1 focus-visible:outline-none"
          >
            <div className="cadence-slider-track">
              <div className="cadence-slider-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
          <span className="text-[11px] tabular-nums text-[var(--text-muted)] w-10">
            {formatDuration(durationMs)}
          </span>
        </div>
      </div>

      {/* Right: Sleep Mode, EQ Shortcut, Queue, Widget, Compact Mode, Volume */}
      <div className="flex items-center justify-end gap-1.5 relative">
        <button
          type="button"
          onClick={() => setSleepOpen((v) => !v)}
          title="Sleep Mode Timer"
          className={`px-2 py-1.5 rounded-[8px] text-[11.5px] font-medium flex items-center gap-1.5 border cadence-transition ${
            sleepTimer.triggered
              ? "bg-[rgba(251,191,36,0.14)] border-[var(--semantic-warning)] text-[var(--semantic-warning)]"
              : sleepTimer.active
                ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]"
                : "bg-transparent border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          }`}
        >
          <Moon size={14} />
          {sleepTimer.active && (
            <span className="tabular-nums">
              {sleepTimer.mode === "minutes"
                ? formatSleepClock(sleepTimer.remainingSecs)
                : `${sleepTimer.remainingSongs}s`}
            </span>
          )}
          {!sleepTimer.active && sleepTimer.triggered && <span>Sleep</span>}
        </button>

        <SleepTimerPopover open={sleepOpen} onClose={() => setSleepOpen(false)} />

        <button
          type="button"
          onClick={() => setActiveTab("equalizer")}
          title={`Equalizer (${eqEnabled ? activePreset : "Bypassed"})`}
          className={`px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium flex items-center gap-1.5 border cadence-transition ${
            activeTab === "equalizer"
              ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]"
              : eqEnabled
                ? "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                : "bg-transparent border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
          }`}
        >
          <Sliders size={13} />
          <span className="hidden xl:inline">{eqEnabled ? activePreset : "EQ Off"}</span>
          {eqEnabled && (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-playing)]" />
          )}
        </button>

        <button
          type="button"
          onClick={toggleLyricsOverlay}
          aria-pressed={lyricsOverlayOpen}
          title="Live Lyrics Overlay"
          className={`p-2 rounded-[8px] cadence-transition ${
            lyricsOverlayOpen
              ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          }`}
        >
          <AlignLeft size={16} />
        </button>

        <button
          type="button"
          onClick={toggleQueue}
          aria-pressed={queueOpen}
          title="Toggle Queue Rail (Q)"
          className={`p-2 rounded-[8px] cadence-transition ${
            queueOpen
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          }`}
        >
          <ListMusic size={16} />
        </button>

        <button
          type="button"
          onClick={() => void api.toggleDesktopWidget()}
          title="Floating Desktop Widget"
          className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
        >
          <PictureInPicture2 size={15} />
        </button>

        <button
          type="button"
          onClick={() => void setCompactMode(true)}
          title="Compact Mini-Player"
          className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
        >
          <Minimize2 size={15} />
        </button>

        <div className="flex items-center gap-1.5 w-28 pl-1">
          <button
            type="button"
            onClick={() => void toggleMute()}
            title="Mute / Unmute (M)"
            className="p-1.5 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cadence-transition"
          >
            {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <div
            ref={volTrackRef}
            role="slider"
            tabIndex={0}
            aria-label="Volume"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(volPct)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handleVolPointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) handleVolPointer(e.clientX);
            }}
            className="cadence-slider flex-1"
          >
            <div className="cadence-slider-track">
              <div className="cadence-slider-fill" style={{ width: `${volPct}%` }} />
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
