import { useEffect } from "react";
import {
  Activity,
  AudioLines,
  BarChart3,
  EyeOff,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
} from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { useEqStore } from "../store/useEqStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "../components/ArtworkImage";
import { AudioVisualizer } from "../components/AudioVisualizer";
import { api, artworkToUrl } from "../lib/tauri";
import { formatAudioBadge, formatDuration } from "../lib/format";
import type { VisualizerMode } from "../types";

const VIS_MODES: { id: VisualizerMode; label: string; icon: typeof BarChart3 }[] = [
  { id: "off", label: "Off", icon: EyeOff },
  { id: "bars", label: "Spectrum", icon: BarChart3 },
  { id: "analyzer", label: "Analyzer", icon: Activity },
  { id: "waveform", label: "Waveform", icon: AudioLines },
];

export function NowPlayingView() {
  const currentSong = usePlayerStore((s) => s.currentSong);
  const status = usePlayerStore((s) => s.status);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const visualizerMode = useSettingsStore((s) => s.settings.visualizerMode);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const eqEnabled = useEqStore((s) => s.settings.enabled);
  const activePreset = useEqStore((s) => s.settings.activePreset);
  const setActiveTab = useUiStore((s) => s.setActiveTab);

  useEffect(() => {
    const active = visualizerMode !== "off";
    void api.setVisualizerEnabled(active);
    return () => {
      // Keep tap active if equalizer view is mounted; App manages view-based tap too
    };
  }, [visualizerMode]);

  const bgUrl = artworkToUrl(currentSong?.artworkPath);
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <div className="relative flex-1 overflow-y-auto flex flex-col justify-between p-6">
      {/* Subtle Ambient Artwork Backdrop */}
      {bgUrl && (
        <div
          aria-hidden="true"
          style={{ backgroundImage: `url(${bgUrl})` }}
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-3xl scale-110"
        />
      )}

      <div className="relative z-10 max-w-4xl w-full mx-auto flex-1 flex flex-col justify-center gap-6 py-4">
        <div className="flex flex-col md:flex-row items-center md:items-end gap-7">
          <ArtworkImage
            path={currentSong?.artworkPath}
            sizeClass="w-56 h-56 md:w-64 md:h-64"
            radiusClass="rounded-[14px]"
            iconSize={56}
          />

          <div className="flex-1 min-w-0 text-center md:text-left space-y-3">
            {currentSong ? (
              <>
                <div className="flex items-center justify-center md:justify-start gap-2">
                  <span className="px-2 py-0.5 rounded-[6px] text-[11px] font-semibold tabular-nums bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    {formatAudioBadge(
                      currentSong.format,
                      currentSong.sampleRate,
                      currentSong.bitrateKbps,
                    )}
                  </span>
                  {currentSong.channels && (
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {currentSong.channels === 2 ? "Stereo" : `${currentSong.channels}ch`}
                    </span>
                  )}
                </div>

                <h1 className="heading-tight text-[24px] md:text-[28px] font-semibold text-[var(--text-primary)] leading-tight">
                  {currentSong.title}
                </h1>
                <div className="text-[15px] text-[var(--text-secondary)]">
                  {currentSong.artist}
                </div>
                <div className="text-[13px] text-[var(--text-muted)]">
                  {currentSong.album}
                  {currentSong.year ? ` · ${currentSong.year}` : ""}
                </div>
              </>
            ) : (
              <div>
                <h1 className="heading-tight text-[24px] font-semibold text-[var(--text-primary)]">
                  Ready to Play
                </h1>
                <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
                  Pick a song from your Library, Folders, or Playlists.
                </p>
              </div>
            )}

            {/* Quick EQ + Visualizer Mode Switcher */}
            <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("equalizer")}
                className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[12px] font-medium flex items-center gap-1.5 cadence-transition"
              >
                <Sliders size={13} className="text-[var(--accent-primary)]" />
                EQ: {eqEnabled ? activePreset : "Off"}
              </button>

              <div className="flex items-center p-0.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                {VIS_MODES.map((m) => {
                  const Icon = m.icon;
                  const active = visualizerMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void updateSettings({ visualizerMode: m.id })}
                      className={`px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium flex items-center gap-1 cadence-transition ${
                        active
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon size={12} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Visualizer Canvas */}
        {visualizerMode !== "off" && <AudioVisualizer mode={visualizerMode} height={132} />}

        {/* Seek & Large Transport Controls */}
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-[12px] tabular-nums text-[var(--text-secondary)] w-11 text-right">
              {formatDuration(positionMs)}
            </span>
            <div
              onClick={(e) => {
                if (durationMs <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                void seek(Math.round(ratio * durationMs));
              }}
              className="cadence-slider flex-1"
            >
              <div className="cadence-slider-track">
                <div className="cadence-slider-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <span className="text-[12px] tabular-nums text-[var(--text-secondary)] w-11">
              {formatDuration(durationMs)}
            </span>
          </div>

          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => void toggleShuffle()}
              className={`p-2 rounded-[8px] ${
                shuffle ? "text-[var(--accent-primary)] bg-[var(--accent-soft)]" : "text-[var(--text-secondary)]"
              }`}
            >
              <Shuffle size={17} />
            </button>
            <button
              type="button"
              onClick={() => void previous()}
              className="p-2.5 rounded-[10px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <SkipBack size={22} fill="currentColor" />
            </button>
            <button
              type="button"
              disabled={!currentSong}
              onClick={() => void togglePlayPause()}
              className="w-12 h-12 rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)] flex items-center justify-center disabled:opacity-40 hover:brightness-110 cadence-transition"
            >
              {status === "playing" ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void next()}
              className="p-2.5 rounded-[10px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <SkipForward size={22} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => void cycleRepeat()}
              className={`p-2 rounded-[8px] ${
                repeatMode !== "off"
                  ? "text-[var(--accent-primary)] bg-[var(--accent-soft)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {repeatMode === "one" ? <Repeat1 size={17} /> : <Repeat size={17} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
