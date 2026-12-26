import { useEffect } from "react";
import { Activity, AlignLeft, AudioLines, BarChart3, EyeOff, Sliders } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { useEqStore } from "../store/useEqStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "../components/ArtworkImage";
import { AudioVisualizer } from "../components/AudioVisualizer";
import { LyricsPanel } from "../components/LyricsPanel";
import { api, artworkToUrl } from "../lib/tauri";
import { formatAudioBadge } from "../lib/format";
import type { VisualizerMode } from "../types";

const VIS_MODES: { id: VisualizerMode; label: string; icon: typeof BarChart3 }[] = [
  { id: "off", label: "Off", icon: EyeOff },
  { id: "bars", label: "Spectrum", icon: BarChart3 },
  { id: "analyzer", label: "Analyzer", icon: Activity },
  { id: "waveform", label: "Waveform", icon: AudioLines },
  { id: "lyrics", label: "Lyrics", icon: AlignLeft },
];

export function NowPlayingView() {
  const currentSong = usePlayerStore((s) => s.currentSong);

  const visualizerMode = useSettingsStore((s) => s.settings.visualizerMode);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const eqEnabled = useEqStore((s) => s.settings.enabled);
  const activePreset = useEqStore((s) => s.settings.activePreset);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const setLyricsOverlayOpen = useUiStore((s) => s.setLyricsOverlayOpen);

  useEffect(() => {
    const active = visualizerMode !== "off" && visualizerMode !== "lyrics";
    void api.setVisualizerEnabled(active);
  }, [visualizerMode]);

  const bgUrl = artworkToUrl(currentSong?.artworkPath);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col p-6 overflow-hidden">
      {/* Subtle Ambient Artwork Backdrop */}
      {bgUrl && (
        <div
          aria-hidden="true"
          style={{ backgroundImage: `url(${bgUrl})` }}
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-3xl scale-110"
        />
      )}

      <div className="relative z-10 max-w-5xl w-full h-full mx-auto flex flex-col gap-6 min-h-0">
        {/* Top Track Hero & Mode Controls */}
        <div className="flex flex-col md:flex-row items-center md:items-end gap-7 shrink-0 pt-1">
          <ArtworkImage
            path={currentSong?.artworkPath}
            sizeClass="w-48 h-48 md:w-56 md:h-56"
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

                <h1 className="heading-tight text-[24px] md:text-[28px] font-semibold text-[var(--text-primary)] leading-tight truncate">
                  {currentSong.title}
                </h1>
                <div className="text-[15px] text-[var(--text-secondary)] truncate">
                  {currentSong.artist}
                </div>
                <div className="text-[13px] text-[var(--text-muted)] truncate">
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

        {/* Expanded Visualizer / Lyrics Stage */}
        {visualizerMode === "lyrics" ? (
          <div className="flex-1 min-h-[240px] w-full">
            <LyricsPanel
              song={currentSong}
              variant="inline"
              onExpandOverlay={() => setLyricsOverlayOpen(true)}
            />
          </div>
        ) : visualizerMode !== "off" ? (
          <div className="flex-1 min-h-[240px] w-full">
            <AudioVisualizer mode={visualizerMode} height="fill" />
          </div>
        ) : (
          <div className="flex-1 min-h-[120px] rounded-[14px] border border-dashed border-[var(--border-subtle)] flex items-center justify-center text-[13px] text-[var(--text-muted)]">
            Visualizer is off — choose Spectrum, Analyzer, Waveform, or Lyrics above.
          </div>
        )}
      </div>
    </div>
  );
}
