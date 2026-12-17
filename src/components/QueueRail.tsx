import { useEffect } from "react";
import { History, ListMusic, Play, X } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "./ArtworkImage";
import { formatDuration } from "../lib/format";

export function QueueRail() {
  const queueOpen = useUiStore((s) => s.queueOpen);
  const setQueueOpen = useUiStore((s) => s.setQueueOpen);
  const queueTab = useUiStore((s) => s.queueTab);
  const setQueueTab = useUiStore((s) => s.setQueueTab);

  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const status = usePlayerStore((s) => s.status);
  const history = usePlayerStore((s) => s.history);
  const refreshHistory = usePlayerStore((s) => s.refreshHistory);
  const playSongs = usePlayerStore((s) => s.playSongs);
  const playSong = usePlayerStore((s) => s.playSong);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);

  useEffect(() => {
    if (queueOpen && queueTab === "history") {
      void refreshHistory();
    }
  }, [queueOpen, queueTab, refreshHistory]);

  if (!queueOpen) return null;

  return (
    <aside
      aria-label="Queue and history"
      className="w-[300px] shrink-0 bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col min-h-0 max-lg:fixed max-lg:right-0 max-lg:top-0 max-lg:bottom-[88px] max-lg:z-40 max-lg:shadow-2xl"
    >
      <div className="h-12 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center gap-1 bg-[var(--bg-canvas)] p-1 rounded-[8px]">
          <button
            type="button"
            onClick={() => setQueueTab("up-next")}
            className={`px-2.5 py-1 rounded-[6px] text-xs font-medium flex items-center gap-1.5 cadence-transition ${
              queueTab === "up-next"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <ListMusic size={13} />
            Up Next
            {queue.length > 0 && (
              <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
                {queue.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setQueueTab("history")}
            className={`px-2.5 py-1 rounded-[6px] text-xs font-medium flex items-center gap-1.5 cadence-transition ${
              queueTab === "history"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <History size={13} />
            History
          </button>
        </div>

        <button
          type="button"
          onClick={() => setQueueOpen(false)}
          aria-label="Close queue rail"
          className="p-1.5 rounded-[7px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cadence-transition"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {queueTab === "up-next" ? (
          queue.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[var(--text-muted)]">
              Your playback queue is empty. Double-click any song to start playing.
            </div>
          ) : (
            queue.map((song, idx) => {
              const isCurrent = queueIndex === idx;
              return (
                <div
                  key={`${song.id}-${idx}`}
                  onDoubleClick={() => void playSongs(queue, idx)}
                  className={`group flex items-center gap-2.5 px-2 py-1.5 rounded-[8px] cursor-pointer cadence-transition ${
                    isCurrent
                      ? "bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                      : "hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <div className="relative shrink-0">
                    <ArtworkImage
                      path={song.artworkPath}
                      sizeClass="w-9 h-9"
                      radiusClass="rounded-[6px]"
                      iconSize={14}
                    />
                    {isCurrent && status === "playing" && (
                      <div className="absolute inset-0 bg-black/45 rounded-[6px] flex items-center justify-center gap-[2px] p-2">
                        <span className="eq-bar w-[2px] h-3 bg-[var(--semantic-playing)] rounded-full" />
                        <span className="eq-bar w-[2px] h-3 bg-[var(--semantic-playing)] rounded-full" />
                        <span className="eq-bar w-[2px] h-3 bg-[var(--semantic-playing)] rounded-full" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[12.5px] font-medium truncate ${
                        isCurrent ? "text-[var(--accent-primary)]" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {song.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {song.artist}
                    </div>
                  </div>
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)] group-hover:hidden">
                    {formatDuration(song.durationMs)}
                  </span>
                  <div className="hidden group-hover:flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void playSongs(queue, idx);
                      }}
                      aria-label="Play track"
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Play size={12} fill="currentColor" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeFromQueue(idx);
                      }}
                      aria-label="Remove from queue"
                      className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--semantic-error)]"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : history.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs text-[var(--text-muted)]">
            No playback history yet.
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              onDoubleClick={() => void playSong(item.song.id)}
              className="group flex items-center gap-2.5 px-2 py-1.5 rounded-[8px] hover:bg-[var(--surface-hover)] cursor-pointer cadence-transition"
            >
              <ArtworkImage
                path={item.song.artworkPath}
                sizeClass="w-8 h-8"
                radiusClass="rounded-[6px]"
                iconSize={13}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                  {item.song.title}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                  {item.song.artist}
                </div>
              </div>
              <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                {formatDuration(item.song.durationMs)}
              </span>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
