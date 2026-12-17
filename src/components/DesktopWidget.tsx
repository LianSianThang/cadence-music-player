import { useEffect, useState } from "react";
import { Maximize2, Moon, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { api, artworkToUrl, events } from "../lib/tauri";
import { extractAccessibleAccent } from "../lib/color";
import { formatDuration } from "../lib/format";
import { ArtworkImage } from "./ArtworkImage";
import { formatSleepClock } from "./SleepTimerPopover";
import type { PlaybackStateSnapshot, SleepTimerState } from "../types";

export function DesktopWidget() {
  const [snap, setSnap] = useState<PlaybackStateSnapshot | null>(null);
  const [posMs, setPosMs] = useState(0);
  const [durMs, setDurMs] = useState(0);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState | null>(null);

  useEffect(() => {
    void api.getSettings().then((s) => {
      setTheme(s.theme);
      document.documentElement.setAttribute("data-theme", s.theme);
    });
    void api.getPlaybackState().then((s) => {
      setSnap(s);
      setPosMs(s.positionMs);
      setDurMs(s.durationMs);
    });
    void api.getSleepTimer().then(setSleepTimer).catch(() => {});

    const u1 = events.onAudioState((s) => {
      setSnap(s);
      setPosMs(s.positionMs);
      setDurMs(s.durationMs);
    });
    const u2 = events.onAudioPosition((p) => {
      setPosMs(p.positionMs);
      if (p.durationMs > 0) setDurMs(p.durationMs);
    });
    const u3 = events.onSleepTimer(setSleepTimer);

    return () => {
      void u1.then((f) => f());
      void u2.then((f) => f());
      void u3.then((f) => f());
    };
  }, []);

  const currentSong = snap?.currentSong ?? null;
  const isPlaying = snap?.status === "playing";
  const pct = durMs > 0 ? Math.min(100, (posMs / durMs) * 100) : 0;

  useEffect(() => {
    const artUrl = artworkToUrl(currentSong?.artworkPath);
    let cancelled = false;
    void extractAccessibleAccent(artUrl, theme).then(({ accent, soft, contrastText }) => {
      if (cancelled) return;
      const root = document.documentElement.style;
      root.setProperty("--accent-primary", accent);
      root.setProperty("--accent-soft", soft);
      root.setProperty("--accent-contrast", contrastText);
    });
    return () => {
      cancelled = true;
    };
  }, [currentSong?.artworkPath, theme]);

  return (
    <div className="w-screen h-screen p-1 bg-transparent select-none overflow-hidden">
      <div
        data-tauri-drag-region
        style={{ boxShadow: "var(--shadow-popover)" }}
        className="relative w-full h-full rounded-[14px] bg-[var(--bg-dock)] backdrop-blur-md border border-[var(--border-dock)] flex items-center gap-3 px-3 overflow-hidden cursor-grab active:cursor-grabbing"
      >
        {/* Artwork + Playing Pulse Badge */}
        <div data-tauri-drag-region className="relative shrink-0">
          <ArtworkImage
            path={currentSong?.artworkPath}
            sizeClass="w-[54px] h-[54px]"
            radiusClass="rounded-[10px]"
            iconSize={22}
          />
          {isPlaying && (
            <div className="absolute -bottom-1 -right-1 px-1 py-0.5 rounded-[5px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-end gap-[2px] h-3.5">
              <span className="eq-bar w-[2px] h-2 bg-[var(--semantic-playing)] rounded-full" />
              <span className="eq-bar w-[2px] h-2 bg-[var(--semantic-playing)] rounded-full" />
              <span className="eq-bar w-[2px] h-2 bg-[var(--semantic-playing)] rounded-full" />
            </div>
          )}
        </div>

        {/* Track Title & Artist (Draggable area) */}
        <div data-tauri-drag-region className="min-w-0 flex-1 pr-1">
          <div
            data-tauri-drag-region
            className="text-[13px] font-semibold text-[var(--text-primary)] truncate leading-snug"
          >
            {currentSong?.title ?? "Cadence Ready"}
          </div>
          <div
            data-tauri-drag-region
            className="text-[11.5px] text-[var(--text-secondary)] truncate mt-0.5"
          >
            {currentSong ? currentSong.artist : "Select a song to play"}
          </div>
          <div
            data-tauri-drag-region
            className="text-[10.5px] tabular-nums text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5 truncate"
          >
            {sleepTimer?.triggered ? (
              <span className="text-[var(--semantic-warning)] font-semibold flex items-center gap-1 truncate">
                <Moon size={10} /> Sleep Mode Triggered
              </span>
            ) : (
              <>
                <span>
                  {currentSong
                    ? `${formatDuration(posMs)} / ${formatDuration(durMs)}`
                    : "Offline Audio"}
                </span>
                {sleepTimer?.active && (
                  <span className="text-[var(--accent-primary)] font-medium flex items-center gap-0.5">
                    · <Moon size={9} />{" "}
                    {sleepTimer.mode === "minutes"
                      ? formatSleepClock(sleepTimer.remainingSecs)
                      : `${sleepTimer.remainingSongs}s`}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {/* Transport + Window Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void api.previousTrack()}
            title="Previous Track"
            className="p-1.5 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
          >
            <SkipBack size={15} fill="currentColor" />
          </button>

          <button
            type="button"
            disabled={!currentSong}
            onClick={() => void api.togglePlayPause()}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="w-9 h-9 rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)] flex items-center justify-center hover:brightness-110 active:scale-95 disabled:opacity-40 cadence-transition"
          >
            {isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" className="ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void api.nextTrack()}
            title="Next Track"
            className="p-1.5 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
          >
            <SkipForward size={15} fill="currentColor" />
          </button>

          <div className="flex flex-col gap-0.5 ml-0.5">
            <button
              type="button"
              onClick={() => void api.showMainWindow()}
              title="Open Cadence"
              className="p-1 rounded-[5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
            >
              <Maximize2 size={11} />
            </button>
            <button
              type="button"
              onClick={() => void api.quitApp()}
              title="Close Cadence"
              className="p-1 rounded-[5px] text-[var(--text-muted)] hover:text-[var(--semantic-error)] hover:bg-[var(--surface-hover)] cadence-transition"
            >
              <X size={11} />
            </button>
          </div>
        </div>

        {/* Bottom Progress Strip (click-to-seek) */}
        <div
          onClick={(e) => {
            if (durMs <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            void api.seekTo(Math.round(ratio * durMs));
          }}
          title="Seek"
          className="absolute bottom-0 left-0 right-0 h-[3.5px] bg-[var(--border-subtle)] cursor-pointer hover:h-[5px] transition-all"
        >
          <div
            className="h-full bg-[var(--accent-primary)]"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
