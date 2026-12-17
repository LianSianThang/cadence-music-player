import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Play, Search, Shuffle } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { api } from "../lib/tauri";
import type { Song } from "../types";
import { ArtworkImage } from "../components/ArtworkImage";
import { SongTable } from "../components/SongTable";
import { formatTotalDuration } from "../lib/format";
import { EmptyLibraryOnboarding } from "../components/EmptyLibraryOnboarding";

export function AlbumsView() {
  const folders = useLibraryStore((s) => s.folders);
  const albums = useLibraryStore((s) => s.albums);
  const selectedAlbumId = useUiStore((s) => s.selectedAlbumId);
  const setActiveAlbumId = (id: number | null) =>
    useUiStore.setState({ selectedAlbumId: id });

  const playSongs = usePlayerStore((s) => s.playSongs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const [filter, setFilter] = useState("");
  const [albumSongs, setAlbumSongs] = useState<Song[]>([]);

  useEffect(() => {
    if (selectedAlbumId === null) {
      setAlbumSongs([]);
      return;
    }
    void api
      .getSongs({ albumId: selectedAlbumId, sortBy: "track_number", sortDir: "asc" })
      .then(setAlbumSongs);
  }, [selectedAlbumId]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return albums;
    return albums.filter(
      (a) => a.title.toLowerCase().includes(q) || a.artistName.toLowerCase().includes(q),
    );
  }, [albums, filter]);

  if (folders.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  const activeAlbum = albums.find((a) => a.id === selectedAlbumId);

  if (activeAlbum) {
    return (
      <div className="flex-1 flex flex-col min-h-0 p-6 pb-0">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setActiveAlbumId(null)}
              className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            >
              <ArrowLeft size={16} />
            </button>
            <ArtworkImage
              path={activeAlbum.artworkPath}
              sizeClass="w-20 h-20"
              radiusClass="rounded-[12px]"
              iconSize={30}
            />
            <div className="min-w-0">
              <div className="section-micro">Album</div>
              <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)] truncate">
                {activeAlbum.title}
              </h1>
              <div className="text-[13px] text-[var(--text-secondary)] truncate">
                {activeAlbum.artistName}
                {activeAlbum.year ? ` · ${activeAlbum.year}` : ""} ·{" "}
                {activeAlbum.songCount} tracks · {formatTotalDuration(activeAlbum.totalDurationMs)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void playSongs(albumSongs, 0)}
              className="px-4 py-2 rounded-[9px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold flex items-center gap-1.5"
            >
              <Play size={14} fill="currentColor" /> Play Album
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!shuffle) await toggleShuffle();
                await playSongs(albumSongs, 0);
              }}
              className="px-3.5 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 hover:bg-[var(--bg-elevated)]"
            >
              <Shuffle size={14} /> Shuffle
            </button>
          </div>
        </div>

        <SongTable songs={albumSongs} showAlbum={false} />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
            Albums
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] tabular-nums mt-0.5">
            {albums.length.toLocaleString()} albums
          </p>
        </div>
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter albums or artists..."
            className="w-60 pl-8 pr-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none text-[12.5px]"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
        {filtered.map((album) => (
          <button
            key={album.id}
            type="button"
            onClick={() => setActiveAlbumId(album.id)}
            className="group p-3 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-left cadence-transition"
          >
            <ArtworkImage
              path={album.artworkPath}
              sizeClass="w-full aspect-square mb-2.5"
              radiusClass="rounded-[8px]"
              iconSize={30}
            />
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
              {album.title}
            </div>
            <div className="text-[12px] text-[var(--text-secondary)] truncate">
              {album.artistName}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {album.year ? `${album.year} · ` : ""}
              {album.songCount} tracks
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
