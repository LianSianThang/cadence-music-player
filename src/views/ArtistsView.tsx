import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Play, Search, Shuffle, User } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { api } from "../lib/tauri";
import type { Song } from "../types";
import { ArtworkImage } from "../components/ArtworkImage";
import { SongTable } from "../components/SongTable";
import { formatTotalDuration } from "../lib/format";
import { EmptyLibraryOnboarding } from "../components/EmptyLibraryOnboarding";

export function ArtistsView() {
  const folders = useLibraryStore((s) => s.folders);
  const artists = useLibraryStore((s) => s.artists);
  const selectedArtistId = useUiStore((s) => s.selectedArtistId);
  const setActiveArtistId = (id: number | null) =>
    useUiStore.setState({ selectedArtistId: id });

  const playSongs = usePlayerStore((s) => s.playSongs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const [filter, setFilter] = useState("");
  const [artistSongs, setArtistSongs] = useState<Song[]>([]);

  useEffect(() => {
    if (selectedArtistId === null) {
      setArtistSongs([]);
      return;
    }
    void api
      .getSongs({ artistId: selectedArtistId, sortBy: "album", sortDir: "asc" })
      .then(setArtistSongs);
  }, [selectedArtistId]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, filter]);

  if (folders.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  const activeArtist = artists.find((a) => a.id === selectedArtistId);

  if (activeArtist) {
    return (
      <div className="flex-1 flex flex-col min-h-0 p-6 pb-0">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setActiveArtistId(null)}
              className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            >
              <ArrowLeft size={16} />
            </button>
            <ArtworkImage
              path={activeArtist.artworkPath}
              sizeClass="w-16 h-16"
              radiusClass="rounded-full"
              iconSize={26}
            />
            <div className="min-w-0">
              <div className="section-micro">Artist</div>
              <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)] truncate">
                {activeArtist.name}
              </h1>
              <div className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">
                {activeArtist.albumCount} albums · {activeArtist.songCount} tracks ·{" "}
                {formatTotalDuration(activeArtist.totalDurationMs)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void playSongs(artistSongs, 0)}
              className="px-4 py-2 rounded-[9px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold flex items-center gap-1.5"
            >
              <Play size={14} fill="currentColor" /> Play All
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!shuffle) await toggleShuffle();
                await playSongs(artistSongs, 0);
              }}
              className="px-3.5 py-2 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 hover:bg-[var(--bg-elevated)]"
            >
              <Shuffle size={14} /> Shuffle
            </button>
          </div>
        </div>

        <SongTable songs={artistSongs} />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
            Artists
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] tabular-nums mt-0.5">
            {artists.length.toLocaleString()} artists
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
            placeholder="Filter artists..."
            className="w-56 pl-8 pr-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none text-[12.5px]"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
        {filtered.map((artist) => (
          <button
            key={artist.id}
            type="button"
            onClick={() => setActiveArtistId(artist.id)}
            className="group p-3.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-center cadence-transition"
          >
            <div className="mx-auto w-24 h-24 rounded-full overflow-hidden mb-3 flex items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              {artist.artworkPath ? (
                <ArtworkImage
                  path={artist.artworkPath}
                  sizeClass="w-24 h-24"
                  radiusClass="rounded-full"
                  iconSize={28}
                />
              ) : (
                <User size={28} className="text-[var(--text-muted)]" />
              )}
            </div>
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
              {artist.name}
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums mt-0.5">
              {artist.albumCount} albums · {artist.songCount} tracks
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
