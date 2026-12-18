import { useEffect, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { History, ListMusic, Pause, Play, Repeat, Repeat1, Shuffle, X } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { ArtworkImage } from "./ArtworkImage";
import { formatDuration } from "../lib/format";
import type { Song } from "../types";

type QueueEntry =
  | { kind: "header"; id: string; label: string }
  | { kind: "song"; id: string; song: Song; queueIdx: number; orderPos: number; wrapped: boolean };

export function QueueRail() {
  const queueOpen = useUiStore((s) => s.queueOpen);
  const setQueueOpen = useUiStore((s) => s.setQueueOpen);
  const queueTab = useUiStore((s) => s.queueTab);
  const setQueueTab = useUiStore((s) => s.setQueueTab);

  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const playOrder = usePlayerStore((s) => s.playOrder);
  const orderPos = usePlayerStore((s) => s.orderPos);
  const currentSong = usePlayerStore((s) => s.currentSong);
  const status = usePlayerStore((s) => s.status);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const history = usePlayerStore((s) => s.history);
  const refreshHistory = usePlayerStore((s) => s.refreshHistory);
  const jumpToQueuePos = usePlayerStore((s) => s.jumpToQueuePos);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const playSong = usePlayerStore((s) => s.playSong);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);

  const upNextScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (queueOpen && queueTab === "history") {
      void refreshHistory();
    }
  }, [queueOpen, queueTab, refreshHistory]);

  // Resolve real playback sequence (falls back to sequential if playOrder is empty)
  const effectiveOrder = useMemo(() => {
    if (playOrder.length === queue.length && queue.length > 0) {
      return playOrder;
    }
    return queue.map((_, i) => i);
  }, [playOrder, queue]);

  const effectiveOrderPos = useMemo(() => {
    if (effectiveOrder.length === 0) return null;
    if (orderPos !== null && orderPos >= 0 && orderPos < effectiveOrder.length) {
      return orderPos;
    }
    if (queueIndex !== null) {
      const idx = effectiveOrder.indexOf(queueIndex);
      return idx >= 0 ? idx : 0;
    }
    return 0;
  }, [effectiveOrder, orderPos, queueIndex]);

  const activeSong = useMemo(() => {
    if (effectiveOrderPos !== null) {
      const qIdx = effectiveOrder[effectiveOrderPos];
      if (qIdx !== undefined && queue[qIdx]) {
        return queue[qIdx];
      }
    }
    return currentSong;
  }, [effectiveOrder, effectiveOrderPos, queue, currentSong]);

  const upcomingRows = useMemo<QueueEntry[]>(() => {
    if (effectiveOrder.length === 0 || effectiveOrderPos === null) return [];

    const rows: QueueEntry[] = [];
    const afterIndices: number[] = [];
    for (let p = effectiveOrderPos + 1; p < effectiveOrder.length; p++) {
      afterIndices.push(p);
    }

    if (afterIndices.length > 0) {
      rows.push({
        kind: "header",
        id: "hdr-next",
        label: shuffle ? "Next Up · Shuffled" : "Next Up",
      });
      for (const p of afterIndices) {
        const qIdx = effectiveOrder[p];
        const song = queue[qIdx];
        if (song) {
          rows.push({
            kind: "song",
            id: `next-${p}-${song.id}`,
            song,
            queueIdx: qIdx,
            orderPos: p,
            wrapped: false,
          });
        }
      }
    }

    if (repeatMode === "all" && effectiveOrderPos > 0) {
      rows.push({
        kind: "header",
        id: "hdr-loop",
        label: "Looping Queue",
      });
      for (let p = 0; p < effectiveOrderPos; p++) {
        const qIdx = effectiveOrder[p];
        const song = queue[qIdx];
        if (song) {
          rows.push({
            kind: "song",
            id: `loop-${p}-${song.id}`,
            song,
            queueIdx: qIdx,
            orderPos: p,
            wrapped: true,
          });
        }
      }
    }

    return rows;
  }, [effectiveOrder, effectiveOrderPos, queue, shuffle, repeatMode]);

  // Keep Next Up scrolled to the immediate next track whenever track, shuffle, or repeat changes
  useEffect(() => {
    const el = upNextScrollRef.current;
    if (!el || queueTab !== "up-next") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [activeSong?.id, effectiveOrderPos, shuffle, repeatMode, queueTab]);

  const virtualizer = useVirtualizer({
    count: upcomingRows.length,
    getScrollElement: () => upNextScrollRef.current,
    estimateSize: (i) => (upcomingRows[i]?.kind === "header" ? 28 : 50),
    overscan: 10,
  });

  if (!queueOpen) return null;

  return (
    <aside
      aria-label="Queue and history"
      className="w-[300px] shrink-0 bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col min-h-0 max-lg:fixed max-lg:right-0 max-lg:top-0 max-lg:bottom-[88px] max-lg:z-40 max-lg:shadow-2xl"
    >
      {/* Top Tabs */}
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

      {queueTab === "up-next" ? (
        queue.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-12 px-5 text-center text-xs text-[var(--text-muted)]">
            Your playback queue is empty. Double-click any song to start playing.
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Pinned Current Song Card */}
            {activeSong && (
              <div className="p-2.5 border-b border-[var(--border-subtle)] shrink-0">
                <div className="flex items-center justify-between px-1 mb-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--accent-primary)]">
                    Now Playing
                  </span>
                  <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                    {shuffle && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium">
                        <Shuffle size={10} /> Shuffle
                      </span>
                    )}
                    {repeatMode !== "off" && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium">
                        {repeatMode === "one" ? <Repeat1 size={10} /> : <Repeat size={10} />}
                        {repeatMode === "one" ? "Loop 1" : "Loop All"}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  key={`now-${activeSong.id}-${effectiveOrderPos}`}
                  onClick={() => void togglePlayPause()}
                  className="queue-reveal group flex items-center gap-2.5 p-2 rounded-[10px] bg-[var(--bg-elevated)] border border-[var(--accent-primary)]/40 cursor-pointer cadence-transition"
                >
                  <div className="relative shrink-0">
                    <ArtworkImage
                      path={activeSong.artworkPath}
                      sizeClass="w-10 h-10"
                      radiusClass="rounded-[7px]"
                      iconSize={16}
                    />
                    <div className="absolute inset-0 bg-black/45 rounded-[7px] flex items-center justify-center">
                      {status === "playing" ? (
                        <div className="flex items-end gap-[2px] h-3.5">
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                        </div>
                      ) : (
                        <Pause size={13} className="text-[var(--text-primary)]" />
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--accent-primary)] truncate">
                      {activeSong.title}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                      {activeSong.artist}
                    </div>
                  </div>
                  <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                    {formatDuration(activeSong.durationMs)}
                  </span>
                </div>

                {repeatMode === "one" && (
                  <div className="mt-1.5 px-1 text-[11px] text-[var(--semantic-playing)] flex items-center gap-1.5">
                    <Repeat1 size={12} /> Repeating current track
                  </div>
                )}
              </div>
            )}

            {/* Dynamic Scrollable Next Up Virtualized List */}
            <div ref={upNextScrollRef} className="flex-1 overflow-y-auto px-2 py-1.5 min-h-0">
              {upcomingRows.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[var(--text-muted)]">
                  End of queue. Enable Loop All or add more songs.
                </div>
              ) : (
                <div
                  key={`list-${shuffle}-${repeatMode}-${effectiveOrderPos}`}
                  className="queue-reveal"
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    width: "100%",
                    position: "relative",
                  }}
                >
                  {virtualizer.getVirtualItems().map((vRow) => {
                    const entry = upcomingRows[vRow.index];
                    if (!entry) return null;

                    if (entry.kind === "header") {
                      return (
                        <div
                          key={entry.id}
                          style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            width: "100%",
                            height: `${vRow.size}px`,
                            transform: `translateY(${vRow.start}px)`,
                          }}
                          className="px-2 flex items-center text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
                        >
                          {entry.label}
                        </div>
                      );
                    }

                    const { song, queueIdx, orderPos: targetOrderPos, wrapped } = entry;

                    return (
                      <div
                        key={entry.id}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          height: `${vRow.size}px`,
                          transform: `translateY(${vRow.start}px)`,
                        }}
                        onDoubleClick={() => void jumpToQueuePos(targetOrderPos)}
                        className={`group flex items-center gap-2.5 px-2 rounded-[8px] hover:bg-[var(--surface-hover)] cursor-pointer cadence-transition ${
                          wrapped ? "opacity-80" : ""
                        }`}
                      >
                        <div className="relative shrink-0">
                          <ArtworkImage
                            path={song.artworkPath}
                            sizeClass="w-8 h-8"
                            radiusClass="rounded-[6px]"
                            iconSize={13}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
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
                              void jumpToQueuePos(targetOrderPos);
                            }}
                            aria-label={`Play ${song.title}`}
                            className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            <Play size={12} fill="currentColor" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void removeFromQueue(queueIdx);
                            }}
                            aria-label={`Remove ${song.title} from queue`}
                            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--semantic-error)]"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )
      ) : (
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {history.length === 0 ? (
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
      )}
    </aside>
  );
}
