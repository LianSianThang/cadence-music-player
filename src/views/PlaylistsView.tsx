import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  GripVertical,
  ListMusic,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
} from "lucide-react";
import { usePlaylistStore } from "../store/usePlaylistStore";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "../components/ArtworkImage";
import { formatDuration, formatTotalDuration } from "../lib/format";

export function PlaylistsView() {
  const playlists = usePlaylistStore((s) => s.playlists);
  const activePlaylistId = usePlaylistStore((s) => s.activePlaylistId);
  const activeSongs = usePlaylistStore((s) => s.activeSongs);
  const selectPlaylist = usePlaylistStore((s) => s.selectPlaylist);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);
  const renamePlaylist = usePlaylistStore((s) => s.renamePlaylist);
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist);
  const addSongs = usePlaylistStore((s) => s.addSongs);
  const removeSong = usePlaylistStore((s) => s.removeSong);
  const reorderSongs = usePlaylistStore((s) => s.reorderSongs);

  const allSongs = useLibraryStore((s) => s.songs);
  const playSongs = usePlayerStore((s) => s.playSongs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const currentSong = usePlayerStore((s) => s.currentSong);
  const pushToast = useUiStore((s) => s.pushToast);

  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalSearch, setModalSearch] = useState("");
  const [selectedToAdd, setSelectedToAdd] = useState<number[]>([]);

  // Drag & drop state with single horizontal insertion line
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);

  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? null;

  const modalCandidates = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    return allSongs
      .filter((s) => s.status === "ok")
      .filter(
        (s) =>
          !q ||
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          s.album.toLowerCase().includes(q),
      )
      .slice(0, 120);
  }, [allSongs, modalSearch]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await createPlaylist(newName.trim());
    setNewName("");
    setCreating(false);
    pushToast({ title: "Playlist created", tone: "success" });
  };

  const handleMove = async (fromIdx: number, toIdx: number) => {
    if (!activePlaylist || fromIdx === toIdx) return;
    const ids = activeSongs.map((item) => item.entryId);
    const [moved] = ids.splice(fromIdx, 1);
    const adjusted = toIdx > fromIdx ? toIdx - 1 : toIdx;
    ids.splice(Math.max(0, Math.min(ids.length, adjusted)), 0, moved);
    await reorderSongs(activePlaylist.id, ids);
  };

  const handleStepMove = async (idx: number, delta: -1 | 1) => {
    if (!activePlaylist) return;
    const target = idx + delta;
    if (target < 0 || target >= activeSongs.length) return;
    const ids = activeSongs.map((item) => item.entryId);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    await reorderSongs(activePlaylist.id, ids);
  };

  return (
    <div className="flex-1 flex min-h-0">
      {/* Left Playlists Sidebar */}
      <div className="w-[260px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 flex flex-col min-h-0">
        <div className="p-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="section-micro">Playlists</span>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="p-1.5 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            title="New Playlist"
          >
            <Plus size={14} />
          </button>
        </div>

        {creating && (
          <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2 bg-[var(--bg-canvas)]">
            <input
              type="text"
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreate();
                if (e.key === "Escape") setCreating(false);
              }}
              placeholder="Playlist name..."
              className="w-full px-2.5 py-1.5 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[12.5px] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-2.5 py-1 rounded-[6px] text-[11.5px] text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleCreate()}
                className="px-2.5 py-1 rounded-[6px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[11.5px] font-semibold"
              >
                Create
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {playlists.length === 0 ? (
            <div className="py-10 px-3 text-center text-xs text-[var(--text-muted)]">
              Create your first playlist to organize tracks without moving files.
            </div>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  setRenaming(false);
                  void selectPlaylist(pl.id);
                }}
                className={`w-full flex items-center gap-2.5 p-2 rounded-[8px] text-left cadence-transition ${
                  activePlaylistId === pl.id
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    : "hover:bg-[var(--surface-hover)] text-[var(--text-primary)]"
                }`}
              >
                <ArtworkImage
                  path={pl.artworkPath}
                  sizeClass="w-9 h-9"
                  radiusClass="rounded-[6px]"
                  iconSize={15}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium truncate">{pl.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {pl.songCount} tracks · {formatTotalDuration(pl.totalDurationMs)}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Playlist Detail */}
      <div className="flex-1 flex flex-col min-h-0 p-6 pb-0">
        {!activePlaylist ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <ListMusic size={34} className="text-[var(--text-muted)] mb-3" />
            <div className="text-[15px] font-medium text-[var(--text-primary)]">
              No playlist selected
            </div>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
              Create or select a playlist from the left panel.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <ArtworkImage
                  path={activePlaylist.artworkPath}
                  sizeClass="w-16 h-16"
                  radiusClass="rounded-[10px]"
                  iconSize={24}
                />
                <div className="min-w-0">
                  {renaming ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && renameText.trim()) {
                            void renamePlaylist(activePlaylist.id, renameText.trim());
                            setRenaming(false);
                          }
                          if (e.key === "Escape") setRenaming(false);
                        }}
                        className="px-2.5 py-1 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--accent-primary)] text-[16px] font-semibold focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (renameText.trim()) {
                            void renamePlaylist(activePlaylist.id, renameText.trim());
                          }
                          setRenaming(false);
                        }}
                        className="px-2.5 py-1 rounded-[7px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)] truncate">
                      {activePlaylist.name}
                    </h1>
                  )}
                  <div className="text-[12.5px] text-[var(--text-secondary)] tabular-nums mt-0.5">
                    {activeSongs.length} tracks · {formatTotalDuration(activePlaylist.totalDurationMs)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={activeSongs.length === 0}
                  onClick={() =>
                    void playSongs(
                      activeSongs.map((s) => s.song),
                      0,
                    )
                  }
                  className="px-3.5 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Play size={13} fill="currentColor" /> Play
                </button>
                <button
                  type="button"
                  disabled={activeSongs.length === 0}
                  onClick={async () => {
                    if (!shuffle) await toggleShuffle();
                    await playSongs(
                      activeSongs.map((s) => s.song),
                      0,
                    );
                  }}
                  className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 disabled:opacity-40 hover:bg-[var(--bg-elevated)]"
                >
                  <Shuffle size={13} /> Shuffle
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedToAdd([]);
                    setModalSearch("");
                    setShowAddModal(true);
                  }}
                  className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 hover:bg-[var(--bg-elevated)]"
                >
                  <Plus size={14} /> Add Songs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenameText(activePlaylist.name);
                    setRenaming(true);
                  }}
                  title="Rename Playlist"
                  className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => void deletePlaylist(activePlaylist.id)}
                  title="Delete Playlist"
                  className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {/* Reorderable Track List */}
            <div className="flex-1 overflow-y-auto py-2">
              {activeSongs.length === 0 ? (
                <div className="py-16 text-center text-sm text-[var(--text-muted)]">
                  This playlist has no songs yet. Click "Add Songs" or right-click any track.
                </div>
              ) : (
                activeSongs.map((item, idx) => {
                  const isCurrent = currentSong?.id === item.song.id;
                  const showTopLine = dropInsertIdx === idx && dragIdx !== null && dragIdx !== idx;
                  const showBottomLine =
                    idx === activeSongs.length - 1 &&
                    dropInsertIdx === activeSongs.length &&
                    dragIdx !== null;

                  return (
                    <div key={item.entryId} className="relative">
                      {showTopLine && (
                        <div className="h-[2px] w-full bg-[var(--accent-primary)] rounded-full my-0.5" />
                      )}
                      <div
                        draggable
                        onDragStart={() => setDragIdx(idx)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const after = e.clientY - rect.top > rect.height / 2;
                          setDropInsertIdx(after ? idx + 1 : idx);
                        }}
                        onDragEnd={() => {
                          if (dragIdx !== null && dropInsertIdx !== null) {
                            void handleMove(dragIdx, dropInsertIdx);
                          }
                          setDragIdx(null);
                          setDropInsertIdx(null);
                        }}
                        onDoubleClick={() =>
                          void playSongs(
                            activeSongs.map((s) => s.song),
                            idx,
                          )
                        }
                        className={`group flex items-center gap-3 px-2.5 h-[52px] rounded-[8px] border-b border-[var(--border-subtle)] cursor-pointer cadence-transition ${
                          isCurrent
                            ? "bg-[var(--bg-elevated)]"
                            : "hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <GripVertical
                          size={14}
                          className="text-[var(--text-muted)] cursor-grab shrink-0"
                        />
                        <span className="w-6 text-center text-xs tabular-nums text-[var(--text-muted)]">
                          {idx + 1}
                        </span>
                        <ArtworkImage
                          path={item.song.artworkPath}
                          sizeClass="w-9 h-9"
                          radiusClass="rounded-[6px]"
                          iconSize={15}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[13px] font-medium truncate ${
                              isCurrent ? "text-[var(--accent-primary)]" : "text-[var(--text-primary)]"
                            }`}
                          >
                            {item.song.title}
                          </div>
                          <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                            {item.song.artist} · {item.song.album}
                          </div>
                        </div>

                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 cadence-transition">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleStepMove(idx, -1);
                            }}
                            title="Move Up"
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] disabled:opacity-30 text-[var(--text-secondary)]"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeSongs.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleStepMove(idx, 1);
                            }}
                            title="Move Down"
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] disabled:opacity-30 text-[var(--text-secondary)]"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void removeSong(activePlaylist.id, item.entryId);
                            }}
                            title="Remove from Playlist"
                            className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--semantic-error)]"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        <span className="text-[12px] tabular-nums text-[var(--text-muted)] w-12 text-right">
                          {formatDuration(item.song.durationMs)}
                        </span>
                      </div>
                      {showBottomLine && (
                        <div className="h-[2px] w-full bg-[var(--accent-primary)] rounded-full my-0.5" />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* Add Songs Modal */}
      {showAddModal && activePlaylist && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] flex flex-col max-h-[78vh]">
            <div className="p-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="font-semibold text-[15px]">
                Add Songs to "{activePlaylist.name}"
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-3 border-b border-[var(--border-subtle)]">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  autoFocus
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Search songs..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12.5px] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {modalCandidates.map((song) => {
                const checked = selectedToAdd.includes(song.id);
                return (
                  <label
                    key={song.id}
                    className="flex items-center gap-3 px-2.5 py-2 rounded-[8px] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedToAdd((prev) =>
                          checked ? prev.filter((id) => id !== song.id) : [...prev, song.id],
                        )
                      }
                      className="accent-[var(--accent-primary)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium truncate">{song.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {song.artist} · {song.album}
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatDuration(song.durationMs)}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="p-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-[12px] text-[var(--text-muted)]">
                {selectedToAdd.length} selected
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-1.5 rounded-[8px] text-[12.5px] text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedToAdd.length === 0}
                  onClick={async () => {
                    await addSongs(activePlaylist.id, selectedToAdd);
                    setShowAddModal(false);
                    pushToast({
                      title: `Added ${selectedToAdd.length} track(s)`,
                      tone: "success",
                    });
                  }}
                  className="px-4 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold disabled:opacity-40"
                >
                  Add Selected
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
