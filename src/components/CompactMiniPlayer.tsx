import {
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "./ArtworkImage";
import { formatDuration } from "../lib/format";

export function CompactMiniPlayer() {
  const currentSong = usePlayerStore((s) => s.currentSong);
  const status = usePlayerStore((s) => s.status);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const setCompactMode = useUiStore((s) => s.setCompactMode);
  const setActiveTab = useUiStore((s) => s.setActiveTab);

  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <div className="h-screen w-screen bg-[var(--bg-canvas)] flex flex-col justify-between p-4 select-none">
      {/* Top Row: Cover + Track + Expand */}
      <div className="flex items-center gap-3 min-w-0">
        <ArtworkImage
          path={currentSong?.artworkPath}
          sizeClass="w-14 h-14"
          radiusClass="rounded-[10px]"
          iconSize={22}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
            {currentSong?.title ?? "No Track Loaded"}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] truncate">
            {currentSong ? `${currentSong.artist} — ${currentSong.album}` : "Cadence Mini"}
          </div>
          <div className="text-[11px] tabular-nums text-[var(--text-muted)] mt-0.5">
            {formatDuration(positionMs)} / {formatDuration(durationMs)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void setCompactMode(false);
            setActiveTab("equalizer");
          }}
          title="Open Equalizer"
          className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
        >
          <Sliders size={15} />
        </button>
        <button
          type="button"
          onClick={() => void setCompactMode(false)}
          title="Expand Full Player"
          className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
        >
          <Maximize2 size={15} />
        </button>
      </div>

      {/* Scrub bar */}
      <div
        onClick={(e) => {
          if (durationMs <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          void seek(Math.round(ratio * durationMs));
        }}
        className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden cursor-pointer my-2"
      >
        <div
          className="h-full bg-[var(--accent-primary)] rounded-full"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void previous()}
            className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <SkipBack size={16} fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={() => void togglePlayPause()}
            disabled={!currentSong}
            className="w-10 h-10 rounded-full flex items-center justify-center bg-[var(--accent-primary)] text-[var(--accent-contrast)] disabled:opacity-40"
          >
            {status === "playing" ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} fill="currentColor" className="ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void next()}
            className="p-2 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <SkipForward size={16} fill="currentColor" />
          </button>
        </div>

        <div className="flex items-center gap-2 w-32">
          <button
            type="button"
            onClick={() => void toggleMute()}
            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => void setVolume(parseFloat(e.target.value))}
            className="w-full accent-[var(--accent-primary)] cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
