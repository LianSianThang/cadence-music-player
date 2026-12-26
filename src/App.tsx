import { useEffect, useRef } from "react";
import {
  Disc3,
  Folder,
  FolderPlus,
  Home,
  Library,
  ListMusic,
  Moon,
  Music2,
  Play,
  Settings,
  Sliders,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { api, artworkToUrl, events } from "./lib/tauri";
import { extractAccessibleAccent } from "./lib/color";
import { useLibraryStore } from "./store/useLibraryStore";
import { usePlayerStore } from "./store/usePlayerStore";
import { useEqStore } from "./store/useEqStore";
import { usePlaylistStore } from "./store/usePlaylistStore";
import { useSettingsStore } from "./store/useSettingsStore";
import { useUiStore } from "./store/useUiStore";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { TransportDock } from "./components/TransportDock";
import { QueueRail } from "./components/QueueRail";
import { LyricsPanel } from "./components/LyricsPanel";
import { CompactMiniPlayer } from "./components/CompactMiniPlayer";
import { SongContextMenu } from "./components/SongContextMenu";
import { HomeView } from "./views/HomeView";
import { LibraryView } from "./views/LibraryView";
import { FoldersView } from "./views/FoldersView";
import { ArtistsView } from "./views/ArtistsView";
import { AlbumsView } from "./views/AlbumsView";
import { PlaylistsView } from "./views/PlaylistsView";
import { EqualizerView } from "./views/EqualizerView";
import { NowPlayingView } from "./views/NowPlayingView";
import { SettingsView } from "./views/SettingsView";
import type { NavTab } from "./types";

const PRIMARY_NAV: { id: NavTab; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "library", label: "Music Library", icon: Library },
  { id: "folders", label: "Folders", icon: Folder },
  { id: "artists", label: "Artists", icon: Users },
  { id: "albums", label: "Albums", icon: Disc3 },
  { id: "playlists", label: "Playlists", icon: ListMusic },
];

const WORKSPACE_NAV: { id: NavTab; label: string; icon: typeof Home }[] = [
  { id: "now-playing", label: "Now Playing", icon: Sparkles },
  { id: "equalizer", label: "Equalizer", icon: Sliders },
  { id: "settings", label: "Settings", icon: Settings },
];

export function App() {
  const searchRef = useRef<HTMLInputElement>(null);
  useKeyboardShortcuts(() => searchRef.current?.focus());

  const activeTab = useUiStore((s) => s.activeTab);
  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const compactMode = useUiStore((s) => s.compactMode);
  const lyricsOverlayOpen = useUiStore((s) => s.lyricsOverlayOpen);
  const setLyricsOverlayOpen = useUiStore((s) => s.setLyricsOverlayOpen);
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const pushToast = useUiStore((s) => s.pushToast);

  const scanProgress = useLibraryStore((s) => s.scanProgress);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const addFolderWithPicker = useLibraryStore((s) => s.addFolderWithPicker);

  const currentSong = usePlayerStore((s) => s.currentSong);
  const sleepTimer = usePlayerStore((s) => s.sleepTimer);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const dismissSleepTimerTriggered = usePlayerStore((s) => s.dismissSleepTimerTriggered);
  const theme = useSettingsStore((s) => s.settings.theme);
  const visualizerMode = useSettingsStore((s) => s.settings.visualizerMode);
  const eqEnabled = useEqStore((s) => s.settings.enabled);

  // Boot initialization & Tauri event listeners
  useEffect(() => {
    void (async () => {
      await useSettingsStore.getState().loadSettings();
      const startup = useSettingsStore.getState().settings.startupView;
      if (startup) {
        useUiStore.getState().setActiveTab(startup);
      }
      await Promise.all([
        useLibraryStore.getState().refreshAll(),
        usePlayerStore.getState().loadPlaybackState(),
        usePlayerStore.getState().loadSleepTimer(),
        useEqStore.getState().loadEq(),
        usePlaylistStore.getState().loadPlaylists(),
      ]);
    })();

    const unlisteners: Promise<() => void>[] = [];

    unlisteners.push(
      events.onAudioState((snap) => {
        usePlayerStore.getState().applySnapshot(snap);
      }),
    );
    unlisteners.push(
      events.onAudioPosition((pos) => {
        usePlayerStore.getState().setPosition(pos.positionMs, pos.durationMs);
      }),
    );
    unlisteners.push(
      events.onVisualizer((frame) => {
        usePlayerStore.getState().setVisualizer(frame);
      }),
    );
    unlisteners.push(
      events.onAudioError((err) => {
        useUiStore.getState().pushToast({
          title: "Playback Issue",
          detail: err.message,
          tone: "warning",
        });
      }),
    );
    unlisteners.push(
      events.onScanProgress((p) => {
        useLibraryStore.getState().setScanProgress(p);
      }),
    );
    unlisteners.push(
      events.onScanComplete((sum) => {
        useLibraryStore.getState().setScanProgress(null);
        void useLibraryStore.getState().refreshAll();
        if (sum.added > 0 || sum.updated > 0 || sum.missing > 0) {
          useUiStore.getState().pushToast({
            title: "Library Scan Complete",
            detail: `+${sum.added} added, ${sum.updated} updated${
              sum.missing > 0 ? `, ${sum.missing} missing` : ""
            }`,
            tone: "success",
          });
        }
      }),
    );
    unlisteners.push(
      events.onSleepTimer((st) => {
        const prev = usePlayerStore.getState().sleepTimer;
        usePlayerStore.getState().setSleepTimerState(st);
        if (st.triggered && !prev.triggered) {
          useUiStore.getState().pushToast({
            title: "Sleep Mode Triggered",
            detail: st.triggeredReason ?? "Playback paused automatically",
            tone: "warning",
          });
        }
      }),
    );

    return () => {
      for (const p of unlisteners) {
        void p.then((fn) => fn());
      }
    };
  }, []);

  // Enable native FFT visualizer tap only when a visualizer-capable view is open
  useEffect(() => {
    const needFft =
      !compactMode &&
      (activeTab === "equalizer" || (activeTab === "now-playing" && visualizerMode !== "off"));
    void api.setVisualizerEnabled(needFft);
  }, [activeTab, compactMode, visualizerMode]);

  // Dynamic album-art accent tinting with WCAG >= 4.5:1 contrast guard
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

  if (compactMode) {
    return (
      <>
        <CompactMiniPlayer />
        <ToastStack toasts={toasts} dismissToast={dismissToast} />
      </>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* 3-Pane Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Left Navigation Rail (236px) */}
        <nav
          aria-label="Primary navigation"
          className="w-[236px] shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col justify-between p-3"
        >
          <div className="space-y-5">
            {/* Brand Header */}
            <div className="px-2 pt-1 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[9px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] flex items-center justify-center">
                  <Music2 size={17} />
                </div>
                <div>
                  <div className="heading-tight text-[15px] font-semibold leading-none">
                    Cadence
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    Local Audio
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const added = await addFolderWithPicker();
                  if (added) {
                    pushToast({ title: "Scanning folder", detail: added.name, tone: "info" });
                  }
                }}
                title="Add Music Folder"
                className="p-1.5 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cadence-transition"
              >
                <FolderPlus size={15} />
              </button>
            </div>

            {/* Library Navigation */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 section-micro">Library</div>
              {PRIMARY_NAV.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full h-10 px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13.5px] font-medium cadence-transition ${
                      active
                        ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <Icon
                      size={16}
                      className={active ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tools & Workspace */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 section-micro">Workspace</div>
              {WORKSPACE_NAV.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full h-10 px-2.5 rounded-[8px] flex items-center justify-between text-[13.5px] font-medium cadence-transition ${
                      active
                        ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        size={16}
                        className={
                          active ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"
                        }
                      />
                      <span>{item.label}</span>
                    </span>
                    {item.id === "equalizer" && eqEnabled && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-playing)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Scan Progress Pill */}
          {isScanning && scanProgress && (
            <div className="p-2.5 rounded-[10px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span className="truncate text-[var(--text-primary)]">
                  Scanning {scanProgress.folderName}
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  {scanProgress.total > 0
                    ? `${Math.round((scanProgress.processed / scanProgress.total) * 100)}%`
                    : "..."}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent-primary)] cadence-transition"
                  style={{
                    width: `${
                      scanProgress.total > 0
                        ? Math.min(100, (scanProgress.processed / scanProgress.total) * 100)
                        : 25
                    }%`,
                  }}
                />
              </div>
              {scanProgress.currentFile && (
                <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                  {scanProgress.currentFile}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Main Stage (1fr) */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--bg-canvas)]">
          {sleepTimer.triggered && (
            <div className="px-5 py-2.5 bg-[rgba(251,191,36,0.12)] border-b border-[rgba(251,191,36,0.3)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 text-[12.5px]">
                <Moon size={15} className="text-[var(--semantic-warning)] shrink-0" />
                <span className="font-semibold text-[var(--semantic-warning)]">
                  Sleep Mode Triggered
                </span>
                <span className="text-[var(--text-secondary)]">
                  {sleepTimer.triggeredReason ?? "Playback paused automatically."}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void togglePlayPause()}
                  className="px-2.5 py-1 rounded-[7px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[11.5px] font-semibold flex items-center gap-1"
                >
                  <Play size={11} fill="currentColor" /> Resume
                </button>
                <button
                  type="button"
                  onClick={() => void dismissSleepTimerTriggered()}
                  className="px-2 py-1 rounded-[7px] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {activeTab === "home" && <HomeView />}
          {activeTab === "library" && <LibraryView ref={searchRef} />}
          {activeTab === "folders" && <FoldersView />}
          {activeTab === "artists" && <ArtistsView />}
          {activeTab === "albums" && <AlbumsView />}
          {activeTab === "playlists" && <PlaylistsView />}
          {activeTab === "equalizer" && <EqualizerView />}
          {activeTab === "now-playing" && <NowPlayingView />}
          {activeTab === "settings" && <SettingsView />}
        </main>

        {/* Collapsible Right Queue Rail */}
        <QueueRail />

        {/* Full-Workspace Live Lyrics Overlay */}
        {lyricsOverlayOpen && (
          <div className="absolute inset-0 z-30 lyrics-overlay-enter">
            <LyricsPanel
              song={currentSong}
              variant="overlay"
              onCloseOverlay={() => setLyricsOverlayOpen(false)}
            />
          </div>
        )}
      </div>

      {/* Fixed Bottom Transport Dock */}
      <TransportDock />

      <SongContextMenu />
      <ToastStack toasts={toasts} dismissToast={dismissToast} />
    </div>
  );
}

function ToastStack({
  toasts,
  dismissToast,
}: {
  toasts: { id: string; title: string; detail?: string; tone: "info" | "success" | "warning" | "error" }[];
  dismissToast: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-[100px] right-4 z-50 flex flex-col gap-2 max-w-xs pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          style={{ boxShadow: "var(--shadow-popover)" }}
          className="pointer-events-auto p-3 rounded-[10px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-start gap-2.5"
        >
          <span
            className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
              t.tone === "success"
                ? "bg-[var(--semantic-playing)]"
                : t.tone === "warning"
                  ? "bg-[var(--semantic-warning)]"
                  : t.tone === "error"
                    ? "bg-[var(--semantic-error)]"
                    : "bg-[var(--accent-primary)]"
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">{t.title}</div>
            {t.detail && (
              <div className="text-[11.5px] text-[var(--text-secondary)] truncate">{t.detail}</div>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export default App;
