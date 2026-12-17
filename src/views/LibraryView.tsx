import { forwardRef } from "react";
import { ArrowUpDown, Play, Search, Shuffle, X } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { SongTable } from "../components/SongTable";
import { EmptyLibraryOnboarding } from "../components/EmptyLibraryOnboarding";
import type { SortBy } from "../types";

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: "title", label: "Title" },
  { value: "artist", label: "Artist" },
  { value: "album", label: "Album" },
  { value: "duration", label: "Duration" },
  { value: "date_added", label: "Date Added" },
  { value: "track_number", label: "Track Number" },
];

export const LibraryView = forwardRef<HTMLInputElement>(function LibraryView(_, searchRef) {
  const folders = useLibraryStore((s) => s.folders);
  const songs = useLibraryStore((s) => s.songs);
  const search = useLibraryStore((s) => s.search);
  const sortBy = useLibraryStore((s) => s.sortBy);
  const sortDir = useLibraryStore((s) => s.sortDir);
  const statusFilter = useLibraryStore((s) => s.statusFilter);

  const setSearch = useLibraryStore((s) => s.setSearch);
  const setSort = useLibraryStore((s) => s.setSort);
  const setStatusFilter = useLibraryStore((s) => s.setStatusFilter);

  const playSongs = usePlayerStore((s) => s.playSongs);
  const setShuffle = usePlayerStore((s) => s.shuffle);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  if (folders.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  const playableCount = songs.filter((s) => s.status === "ok").length;

  const handleShufflePlay = async () => {
    if (!setShuffle) {
      await toggleShuffle();
    }
    await playSongs(songs, 0);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-6 pb-0">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)] shrink-0">
        <div>
          <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
            Music Library
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] tabular-nums mt-0.5">
            {songs.length.toLocaleString()} indexed · {playableCount.toLocaleString()} playable
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, album..."
              className="w-60 pl-8 pr-7 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "ok" | "issues")}
            className="px-2.5 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] focus:outline-none"
          >
            <option value="all">All Status</option>
            <option value="ok">Playable</option>
            <option value="issues">Issues Only</option>
          </select>

          {/* Sort By */}
          <div className="flex items-center rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
            <select
              value={sortBy}
              onChange={(e) => setSort(e.target.value as SortBy, sortDir)}
              className="px-2.5 py-1.5 bg-transparent text-[12.5px] text-[var(--text-primary)] focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[var(--bg-surface)]">
                  Sort: {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSort(sortBy, sortDir === "asc" ? "desc" : "asc")}
              title={`Direction: ${sortDir.toUpperCase()}`}
              className="px-2 py-1.5 border-l border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowUpDown size={13} />
            </button>
          </div>

          <button
            type="button"
            disabled={playableCount === 0}
            onClick={() => void playSongs(songs, 0)}
            className="px-3.5 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-40 hover:brightness-110 cadence-transition"
          >
            <Play size={13} fill="currentColor" />
            Play All
          </button>

          <button
            type="button"
            disabled={playableCount === 0}
            onClick={() => void handleShufflePlay()}
            className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] font-medium text-[var(--text-primary)] flex items-center gap-1.5 disabled:opacity-40 hover:bg-[var(--bg-elevated)] cadence-transition"
          >
            <Shuffle size={13} />
            Shuffle
          </button>
        </div>
      </div>

      <SongTable songs={songs} />
    </div>
  );
});
