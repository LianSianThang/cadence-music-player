import { useEffect, useState } from "react";
import { FolderPlus, RefreshCw, Trash2 } from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useLibraryStore } from "../store/useLibraryStore";
import { useEqStore } from "../store/useEqStore";
import { useUiStore } from "../store/useUiStore";
import { api } from "../lib/tauri";
import type { ArtworkCacheStats } from "../types";
import { formatBytes } from "../lib/format";

export function SettingsView() {
  const settings = useSettingsStore((s) => s.settings);
  const outputDevices = useSettingsStore((s) => s.outputDevices);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const refreshOutputDevices = useSettingsStore((s) => s.refreshOutputDevices);
  const setOutputDevice = useSettingsStore((s) => s.setOutputDevice);

  const folders = useLibraryStore((s) => s.folders);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const stats = useLibraryStore((s) => s.stats);
  const addFolderWithPicker = useLibraryStore((s) => s.addFolderWithPicker);
  const scanAllFolders = useLibraryStore((s) => s.scanAllFolders);
  const removeFolder = useLibraryStore((s) => s.removeFolder);
  const cleanupMissing = useLibraryStore((s) => s.cleanupMissing);

  const presets = useEqStore((s) => s.presets);
  const pushToast = useUiStore((s) => s.pushToast);

  const [cacheStats, setCacheStats] = useState<ArtworkCacheStats>({ fileCount: 0, totalBytes: 0 });

  const loadCacheStats = () => {
    void api.getArtworkCacheStats().then(setCacheStats).catch(() => {});
  };

  useEffect(() => {
    loadCacheStats();
    void refreshOutputDevices();
  }, [refreshOutputDevices]);

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
          Configure appearance, Windows audio output, equalizer defaults, and local library folders.
        </p>
      </div>

      {/* General */}
      <section className="p-5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <h2 className="section-micro">General</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12.5px] font-medium mb-1.5">Theme</label>
            <select
              value={settings.theme}
              onChange={(e) => void updateSettings({ theme: e.target.value as "dark" | "light" })}
              className="w-full px-3 py-2 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px]"
            >
              <option value="dark">Dark (Default)</option>
              <option value="light">Light</option>
            </select>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium mb-1.5">Startup Screen</label>
            <select
              value={settings.startupView}
              onChange={(e) =>
                void updateSettings({
                  startupView: e.target.value as "home" | "library" | "folders" | "playlists",
                })
              }
              className="w-full px-3 py-2 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px]"
            >
              <option value="home">Home</option>
              <option value="library">Music Library</option>
              <option value="folders">Folders</option>
              <option value="playlists">Playlists</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center justify-between text-[13px] cursor-pointer">
            <span>Scan music folders automatically on startup</span>
            <input
              type="checkbox"
              checked={settings.scanOnStartup}
              onChange={(e) => void updateSettings({ scanOnStartup: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between text-[13px] cursor-pointer">
            <span>
              Turn into floating desktop widget when closing main window (clicking X on widget
              quits Cadence)
            </span>
            <input
              type="checkbox"
              checked={settings.minimizeToTray}
              onChange={(e) => void updateSettings({ minimizeToTray: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <div className="flex items-center justify-between text-[13px] pt-1">
            <span>Floating always-on-top desktop player widget</span>
            <button
              type="button"
              onClick={() => void api.toggleDesktopWidget()}
              className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] hover:bg-[var(--bg-elevated)] cadence-transition"
            >
              Toggle Desktop Widget
            </button>
          </div>
        </div>
      </section>

      {/* Playback */}
      <section className="p-5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <h2 className="section-micro">Playback &amp; Audio Engine</h2>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-[12.5px] font-medium">Windows Audio Output Device</label>
            <button
              type="button"
              onClick={() => void refreshOutputDevices()}
              className="text-[11.5px] text-[var(--accent-primary)] hover:underline"
            >
              Refresh Devices
            </button>
          </div>
          <select
            value={settings.outputDevice ?? ""}
            onChange={async (e) => {
              const dev = e.target.value || null;
              try {
                await setOutputDevice(dev);
                pushToast({
                  title: "Audio output device switched",
                  detail: dev ?? "System Default",
                  tone: "success",
                });
              } catch (err) {
                pushToast({ title: "Failed to switch device", detail: String(err), tone: "error" });
              }
            }}
            className="w-full px-3 py-2 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px]"
          >
            <option value="">System Default Output Device</option>
            {outputDevices.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name} {d.isDefault ? "(Windows Default)" : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between text-[12.5px] mb-1">
            <span className="font-medium">Default Startup Volume</span>
            <span className="tabular-nums text-[var(--text-secondary)]">
              {Math.round(settings.defaultVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.defaultVolume}
            onChange={(e) => void updateSettings({ defaultVolume: parseFloat(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center justify-between text-[13px] cursor-pointer">
            <span>Gapless playback transitions</span>
            <input
              type="checkbox"
              checked={settings.gaplessPlayback}
              onChange={(e) => void updateSettings({ gaplessPlayback: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between text-[13px] cursor-pointer">
            <span>Remember last played song &amp; position across restarts</span>
            <input
              type="checkbox"
              checked={settings.resumePlayback}
              onChange={(e) => void updateSettings({ resumePlayback: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <label className="flex items-start justify-between gap-4 text-[13px] cursor-pointer">
            <div>
              <div>Prevent PC idle sleep while playing (keeps screen off, like a phone)</div>
              <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                Uses Windows Away Mode &amp; Power Requests for idle sleep. Manual Sleep or closing
                a laptop lid still sleeps unless Windows Lid Close Action is set to Do nothing.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.preventSleepDuringPlayback}
              onChange={(e) =>
                void updateSettings({ preventSleepDuringPlayback: e.target.checked })
              }
              className="accent-[var(--accent-primary)] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>
        </div>
      </section>

      {/* Equalizer */}
      <section className="p-5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <h2 className="section-micro">Equalizer Defaults</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <label className="flex items-center justify-between text-[13px] cursor-pointer">
            <span>Enable EQ by default</span>
            <input
              type="checkbox"
              checked={settings.eqEnabledByDefault}
              onChange={(e) => void updateSettings({ eqEnabledByDefault: e.target.checked })}
              className="accent-[var(--accent-primary)] w-4 h-4"
            />
          </label>
          <div>
            <label className="block text-[12.5px] font-medium mb-1">Default Preset</label>
            <select
              value={settings.defaultEqPreset}
              onChange={(e) => void updateSettings({ defaultEqPreset: e.target.value })}
              className="w-full px-3 py-2 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px]"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Library & Folders */}
      <section className="p-5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="section-micro">Music Folders &amp; Library</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void addFolderWithPicker()}
              className="px-3 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12px] font-semibold flex items-center gap-1.5"
            >
              <FolderPlus size={14} /> Add Folder
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void scanAllFolders()}
              className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] flex items-center gap-1.5"
            >
              <RefreshCw size={13} className={isScanning ? "animate-spin" : ""} /> Rescan All
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {folders.length === 0 ? (
            <div className="text-[12.5px] text-[var(--text-muted)]">No music folders added.</div>
          ) : (
            folders.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between p-3 rounded-[9px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
              >
                <div className="min-w-0 pr-3">
                  <div className="text-[13px] font-medium truncate">{f.name}</div>
                  <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                    {f.path} · {f.songCount} tracks
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeFolder(f.id)}
                  className="p-1.5 rounded-[7px] text-[var(--text-muted)] hover:text-[var(--semantic-error)]"
                  title="Remove from library (original files are never touched)"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>

        <label className="flex items-center justify-between text-[13px] cursor-pointer pt-1">
          <span>Extract &amp; cache embedded album artwork</span>
          <input
            type="checkbox"
            checked={settings.extractArtwork}
            onChange={(e) => void updateSettings({ extractArtwork: e.target.checked })}
            className="accent-[var(--accent-primary)] w-4 h-4"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-[12.5px]">
          <div className="text-[var(--text-secondary)]">
            Artwork Cache: <span className="tabular-nums font-medium">{cacheStats.fileCount}</span>{" "}
            files ({formatBytes(cacheStats.totalBytes)})
          </div>
          <div className="flex gap-2">
            {stats && stats.issueSongs > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const removed = await cleanupMissing();
                  pushToast({
                    title: `Removed ${removed} missing track entries`,
                    tone: "info",
                  });
                }}
                className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] hover:bg-[var(--bg-elevated)]"
              >
                Clean Missing Tracks
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const count = await api.clearArtworkCache();
                loadCacheStats();
                pushToast({ title: `Cleared ${count} cached artwork files`, tone: "info" });
              }}
              className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] hover:bg-[var(--bg-elevated)]"
            >
              Clear Artwork Cache
            </button>
          </div>
        </div>

        <div className="text-[11.5px] text-[var(--text-muted)] pt-1">
          Supported Formats: MP3, FLAC, WAV, AAC / M4A, OGG Vorbis, OPUS, WMA, AIFF. Keyboard
          Shortcuts: Space (Play/Pause), Left/Right (±5s, Shift ±15s), Alt+Left/Right (Prev/Next),
          Up/Down (Volume), M (Mute), S (Shuffle), R (Repeat), E (EQ), N (Now Playing), Q (Queue),
          Ctrl+F (Search).
        </div>
      </section>
    </div>
  );
}
