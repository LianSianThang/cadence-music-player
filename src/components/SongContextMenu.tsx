import { useEffect, useState } from "react";
import { FolderOpen, ListEnd, ListPlus, Play, SkipForward } from "lucide-react";
import { useUiStore } from "../store/useUiStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { usePlaylistStore } from "../store/usePlaylistStore";

export function SongContextMenu() {
  const menu = useUiStore((s) => s.contextMenu);
  const setContextMenu = useUiStore((s) => s.setContextMenu);
  const openFolderLocation = useUiStore((s) => s.openFolderLocation);
  const pushToast = useUiStore((s) => s.pushToast);

  const playSong = usePlayerStore((s) => s.playSong);
  const playNextInQueue = usePlayerStore((s) => s.playNextInQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);

  const playlists = usePlaylistStore((s) => s.playlists);
  const addSongs = usePlaylistStore((s) => s.addSongs);

  const [showPlaylists, setShowPlaylists] = useState(false);

  useEffect(() => {
    setShowPlaylists(false);
    const close = () => setContextMenu(null);
    if (menu) {
      window.addEventListener("click", close);
      window.addEventListener("contextmenu", close);
    }
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [menu, setContextMenu]);

  if (!menu) return null;

  const { song } = menu;
  const x = Math.min(menu.x, window.innerWidth - 230);
  const y = Math.min(menu.y, window.innerHeight - 250);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ left: Math.max(8, x), top: Math.max(8, y), boxShadow: "var(--shadow-popover)" }}
      className="fixed z-50 w-52 rounded-[10px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] p-1.5 text-[12.5px] text-[var(--text-primary)]"
    >
      <div className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] mb-1">
        <div className="font-semibold truncate">{song.title}</div>
        <div className="text-[11px] text-[var(--text-muted)] truncate">{song.artist}</div>
      </div>

      <button
        type="button"
        disabled={song.status !== "ok"}
        onClick={() => {
          setContextMenu(null);
          void playSong(song.id);
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] hover:bg-[var(--surface-hover)] disabled:opacity-40 text-left"
      >
        <Play size={13} /> Play Now
      </button>

      <button
        type="button"
        disabled={song.status !== "ok"}
        onClick={() => {
          setContextMenu(null);
          void playNextInQueue([song.id]);
          pushToast({ title: "Added to Play Next", detail: song.title, tone: "info" });
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] hover:bg-[var(--surface-hover)] disabled:opacity-40 text-left"
      >
        <SkipForward size={13} /> Play Next
      </button>

      <button
        type="button"
        disabled={song.status !== "ok"}
        onClick={() => {
          setContextMenu(null);
          void addToQueue([song.id]);
          pushToast({ title: "Added to Queue", detail: song.title, tone: "info" });
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] hover:bg-[var(--surface-hover)] disabled:opacity-40 text-left"
      >
        <ListEnd size={13} /> Add to Queue
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setShowPlaylists((v) => !v)}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[7px] hover:bg-[var(--surface-hover)] text-left"
        >
          <span className="flex items-center gap-2">
            <ListPlus size={13} /> Add to Playlist
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">▸</span>
        </button>

        {showPlaylists && (
          <div
            style={{ boxShadow: "var(--shadow-popover)" }}
            className="mt-1 max-h-40 overflow-y-auto rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-strong)] p-1"
          >
            {playlists.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] text-[var(--text-muted)]">
                No playlists yet
              </div>
            ) : (
              playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    void addSongs(pl.id, [song.id]);
                    pushToast({
                      title: `Added to ${pl.name}`,
                      detail: song.title,
                      tone: "success",
                    });
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-[6px] hover:bg-[var(--surface-hover)] truncate text-[12px]"
                >
                  {pl.name}
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="my-1 border-t border-[var(--border-subtle)]" />

      <button
        type="button"
        onClick={() => {
          setContextMenu(null);
          openFolderLocation(song.folderId, song.relativeDir);
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] hover:bg-[var(--surface-hover)] text-left"
      >
        <FolderOpen size={13} /> Show in Folders
      </button>
    </div>
  );
}
