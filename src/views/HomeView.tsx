import { Clock, Disc3, Folder, FolderPlus, Music, Play, RefreshCw, Users } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "../components/ArtworkImage";
import { EmptyLibraryOnboarding } from "../components/EmptyLibraryOnboarding";
import { formatDuration, formatTotalDuration } from "../lib/format";

export function HomeView() {
  const folders = useLibraryStore((s) => s.folders);
  const stats = useLibraryStore((s) => s.stats);
  const recentlyPlayed = useLibraryStore((s) => s.recentlyPlayed);
  const recentlyAdded = useLibraryStore((s) => s.recentlyAdded);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const addFolderWithPicker = useLibraryStore((s) => s.addFolderWithPicker);
  const scanAllFolders = useLibraryStore((s) => s.scanAllFolders);

  const currentSong = usePlayerStore((s) => s.currentSong);
  const playSongs = usePlayerStore((s) => s.playSongs);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);

  const setActiveTab = useUiStore((s) => s.setActiveTab);
  const openFolderLocation = useUiStore((s) => s.openFolderLocation);

  if (folders.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-7">
      {/* Header + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
            Home
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Local audio workspace — offline, folder-based, lossless-ready.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void addFolderWithPicker()}
            className="px-3.5 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[12.5px] font-medium text-[var(--text-primary)] flex items-center gap-2 cadence-transition"
          >
            <FolderPlus size={15} />
            Add Folder
          </button>
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void scanAllFolders()}
            className="px-3.5 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] disabled:opacity-50 text-[12.5px] font-medium text-[var(--text-primary)] flex items-center gap-2 cadence-transition"
          >
            <RefreshCw size={15} className={isScanning ? "animate-spin" : ""} />
            {isScanning ? "Scanning..." : "Rescan All"}
          </button>
        </div>
      </div>

      {/* Library Summary Strip */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("library")}
            className="p-4 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
          >
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="section-micro">Tracks</span>
              <Music size={15} />
            </div>
            <div className="mt-2 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
              {stats.playableSongs.toLocaleString()}
            </div>
            {stats.issueSongs > 0 && (
              <div className="text-[11px] text-[var(--semantic-warning)] mt-0.5">
                {stats.issueSongs} with issues
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("albums")}
            className="p-4 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
          >
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="section-micro">Albums</span>
              <Disc3 size={15} />
            </div>
            <div className="mt-2 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
              {stats.totalAlbums.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("artists")}
            className="p-4 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
          >
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="section-micro">Artists</span>
              <Users size={15} />
            </div>
            <div className="mt-2 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
              {stats.totalArtists.toLocaleString()}
            </div>
          </button>

          <div className="p-4 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="section-micro">Total Runtime</span>
              <Clock size={15} />
            </div>
            <div className="mt-2 text-[22px] font-semibold tabular-nums text-[var(--text-primary)]">
              {formatTotalDuration(stats.totalDurationMs)}
            </div>
          </div>
        </div>
      )}

      {/* Continue Listening Banner */}
      {currentSong && (
        <section>
          <div className="section-micro mb-2.5">Continue Listening</div>
          <div className="p-4 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <ArtworkImage
                path={currentSong.artworkPath}
                sizeClass="w-16 h-16"
                radiusClass="rounded-[10px]"
                iconSize={24}
              />
              <div className="min-w-0">
                <div className="text-[16px] font-semibold text-[var(--text-primary)] truncate">
                  {currentSong.title}
                </div>
                <div className="text-[13px] text-[var(--text-secondary)] truncate">
                  {currentSong.artist} · {currentSong.album}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                className="px-4 py-2 rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[13px] font-semibold flex items-center gap-2 hover:brightness-110 cadence-transition"
              >
                <Play size={14} fill="currentColor" />
                Resume
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("now-playing")}
                className="px-3.5 py-2 rounded-[9px] bg-[var(--bg-elevated)] text-[12.5px] font-medium text-[var(--text-primary)] hover:brightness-110 cadence-transition"
              >
                Now Playing
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Recently Played */}
      {recentlyPlayed.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="section-micro">Recently Played</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {recentlyPlayed.slice(0, 8).map((song, idx) => (
              <button
                key={song.id}
                type="button"
                onClick={() => void playSongs(recentlyPlayed, idx)}
                className="group flex items-center gap-3 p-2.5 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
              >
                <ArtworkImage
                  path={song.artworkPath}
                  sizeClass="w-11 h-11"
                  radiusClass="rounded-[7px]"
                  iconSize={16}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                    {song.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                    {song.artist}
                  </div>
                </div>
                <span className="text-[11px] tabular-nums text-[var(--text-muted)] pr-1">
                  {formatDuration(song.durationMs)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recently Added */}
      {recentlyAdded.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="section-micro">Recently Added</h2>
            <button
              type="button"
              onClick={() => setActiveTab("library")}
              className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
            >
              View All
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {recentlyAdded.slice(0, 12).map((song, idx) => (
              <button
                key={song.id}
                type="button"
                onClick={() => void playSongs(recentlyAdded, idx)}
                className="group p-3 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
              >
                <div className="relative mb-2.5">
                  <ArtworkImage
                    path={song.artworkPath}
                    sizeClass="w-full aspect-square"
                    radiusClass="rounded-[8px]"
                    iconSize={28}
                  />
                  <div className="absolute right-2 bottom-2 w-8 h-8 rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)] flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 shadow-lg cadence-transition">
                    <Play size={14} fill="currentColor" className="ml-0.5" />
                  </div>
                </div>
                <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {song.title}
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] truncate mt-0.5">
                  {song.artist}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Music Folders Quick Launch */}
      <section>
        <h2 className="section-micro mb-3">Folder Collections</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => openFolderLocation(folder.id, "")}
              className="p-3.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] flex items-center gap-3 text-left cadence-transition"
            >
              <div className="w-10 h-10 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Folder size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                  {folder.name}
                </div>
                <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                  {folder.songCount.toLocaleString()} tracks · {folder.path}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
