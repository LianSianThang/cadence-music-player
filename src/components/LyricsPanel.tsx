import { useEffect, useRef, useState } from "react";
import { AlignLeft, Maximize2, Minus, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { api, artworkToUrl } from "../lib/tauri";
import { ArtworkImage } from "./ArtworkImage";
import type { Song, SongLyrics } from "../types";

interface Props {
  song: Song | null;
  variant?: "inline" | "overlay";
  onCloseOverlay?: () => void;
  onExpandOverlay?: () => void;
}

const EMPTY_LYRICS: SongLyrics = {
  found: false,
  synced: false,
  source: null,
  sourcePath: null,
  lines: [],
};

const SCROLL_SPEEDS = [
  { id: 0, label: "Slowest", pxPerSec: 8 },
  { id: 1, label: "Slow", pxPerSec: 15 },
  { id: 2, label: "Medium", pxPerSec: 24 },
  { id: 3, label: "Fast", pxPerSec: 38 },
] as const;

const SPEED_STORAGE_KEY = "cadence.lyricsScrollSpeed";

function loadSavedSpeedIdx(): number {
  try {
    const raw = localStorage.getItem(SPEED_STORAGE_KEY);
    const parsed = raw !== null ? Number(raw) : 0;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < SCROLL_SPEEDS.length) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function sourceBadgeLabel(lyrics: SongLyrics): string {
  if (!lyrics.found) return "No Lyrics";
  if (lyrics.source === "embedded") return "Lyrics · Embedded";
  const ext = lyrics.source ? `.${lyrics.source}` : "";
  return ext ? `Lyrics · ${ext}` : "Lyrics";
}

export function LyricsPanel({
  song,
  variant = "inline",
  onCloseOverlay,
  onExpandOverlay,
}: Props) {
  const status = usePlayerStore((s) => s.status);

  const isOverlay = variant === "overlay";
  const bgUrl = artworkToUrl(song?.artworkPath);

  const [lyrics, setLyrics] = useState<SongLyrics>(EMPTY_LYRICS);
  const [loading, setLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [autoScroll, setAutoScroll] = useState(true);
  const [speedIdx, setSpeedIdx] = useState<number>(loadSavedSpeedIdx);
  const [showResumePill, setShowResumePill] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const virtualScrollTopRef = useRef(0);
  const manualPauseUntilRef = useRef(0);

  const currentSpeed = SCROLL_SPEEDS[speedIdx] ?? SCROLL_SPEEDS[0];

  const updateSpeedIdx = (next: number) => {
    const clamped = Math.max(0, Math.min(SCROLL_SPEEDS.length - 1, next));
    setSpeedIdx(clamped);
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  };

  // Close overlay with Escape
  useEffect(() => {
    if (!isOverlay || !onCloseOverlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseOverlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOverlay, onCloseOverlay]);

  useEffect(() => {
    manualPauseUntilRef.current = 0;
    virtualScrollTopRef.current = 0;
    setShowResumePill(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }

    if (!song) {
      setLyrics(EMPTY_LYRICS);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    api
      .getSongLyrics(song.id)
      .then((res) => {
        if (!cancelled) {
          setLyrics(res);
          setLoading(false);
          virtualScrollTopRef.current = 0;
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = 0;
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics(EMPTY_LYRICS);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [song?.id, reloadTick]);

  // Smooth continuous auto-scroll using floating-point accumulator so Slowest (8 px/s) never stalls
  useEffect(() => {
    if (!lyrics.found || !autoScroll || status !== "playing") return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const el = scrollContainerRef.current;
      if (el) {
        if (Date.now() >= manualPauseUntilRef.current) {
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
          if (maxScroll > 0 && virtualScrollTopRef.current < maxScroll) {
            virtualScrollTopRef.current = Math.min(
              maxScroll,
              virtualScrollTopRef.current + currentSpeed.pxPerSec * dt,
            );
            el.scrollTop = virtualScrollTopRef.current;
          }
          if (showResumePill) {
            setShowResumePill(false);
          }
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [lyrics.found, autoScroll, status, currentSpeed.pxPerSec, showResumePill]);

  const handleManualInteract = () => {
    if (!autoScroll) return;
    manualPauseUntilRef.current = Date.now() + 4000;
    if (scrollContainerRef.current) {
      virtualScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    setShowResumePill(true);
  };

  const handleScrollEvent = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (!autoScroll || Date.now() < manualPauseUntilRef.current) {
      virtualScrollTopRef.current = el.scrollTop;
    }
  };

  const handleResumeAutoScroll = () => {
    manualPauseUntilRef.current = 0;
    if (scrollContainerRef.current) {
      virtualScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    setShowResumePill(false);
    setAutoScroll(true);
  };

  return (
    <div
      className={`relative h-full w-full flex flex-col overflow-hidden bg-[#0B0C10] ${
        isOverlay ? "" : "rounded-[14px] border border-white/10"
      }`}
    >
      {/* Blurred Album Art Backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {bgUrl ? (
          <div
            style={{ backgroundImage: `url(${bgUrl})` }}
            className={`absolute inset-0 bg-cover bg-center scale-[1.2] blur-[48px] saturate-[1.5] opacity-60 transition-opacity duration-700 ${
              status === "playing" ? "lyrics-backdrop-breathe" : ""
            }`}
          />
        ) : (
          <div
            className="absolute inset-0 opacity-45"
            style={{
              background:
                "radial-gradient(circle at 25% 20%, color-mix(in srgb, var(--accent-primary) 55%, transparent), transparent 60%), radial-gradient(circle at 80% 80%, rgba(99, 102, 241, 0.35), transparent 60%)",
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0C10]/75 via-[#0B0C10]/58 to-[#0B0C10]/85" />
      </div>

      {/* Floating Glass Header */}
      <div
        className={`relative z-10 shrink-0 flex items-center justify-between gap-3 border-b border-white/10 backdrop-blur-md bg-black/20 ${
          isOverlay ? "px-6 py-3.5" : "px-4 py-2.5"
        }`}
      >
        {isOverlay ? (
          <div className="flex items-center gap-3.5 min-w-0">
            <ArtworkImage
              path={song?.artworkPath}
              sizeClass="w-11 h-11"
              radiusClass="rounded-[8px]"
              iconSize={20}
            />
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold text-white truncate">
                {song?.title ?? "No Track Playing"}
              </div>
              <div className="text-[12px] text-white/65 truncate">
                {song
                  ? `${song.artist}${song.album ? ` · ${song.album}` : ""}`
                  : "Pick a song to display lyrics"}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11.5px] font-medium text-white/80 min-w-0">
            <Sparkles size={13} className="text-[var(--accent-primary)] shrink-0" />
            <span className="truncate">
              {loading ? "Loading lyrics…" : sourceBadgeLabel(lyrics)}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {isOverlay && lyrics.found && (
            <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-medium text-white/75 mr-1">
              <AlignLeft size={11} className="text-[var(--accent-primary)]" />
              {sourceBadgeLabel(lyrics)}
            </span>
          )}

          {/* Adjustable Scroll Speed Control */}
          <div
            className="flex items-center p-0.5 rounded-[7px] bg-white/8 border border-white/15"
            title="Auto-scroll speed"
          >
            <button
              type="button"
              onClick={() => updateSpeedIdx(speedIdx - 1)}
              disabled={speedIdx <= 0}
              aria-label="Slower scroll speed"
              className="p-1 rounded-[5px] text-white/75 hover:text-white hover:bg-white/12 disabled:opacity-30 cadence-transition"
            >
              <Minus size={11} />
            </button>
            <span className="px-2 text-[11px] font-medium text-white/90 min-w-[54px] text-center tabular-nums">
              {currentSpeed.label}
            </span>
            <button
              type="button"
              onClick={() => updateSpeedIdx(speedIdx + 1)}
              disabled={speedIdx >= SCROLL_SPEEDS.length - 1}
              aria-label="Faster scroll speed"
              className="p-1 rounded-[5px] text-white/75 hover:text-white hover:bg-white/12 disabled:opacity-30 cadence-transition"
            >
              <Plus size={11} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setAutoScroll((prev) => {
                const next = !prev;
                if (next && scrollContainerRef.current) {
                  manualPauseUntilRef.current = 0;
                  virtualScrollTopRef.current = scrollContainerRef.current.scrollTop;
                  setShowResumePill(false);
                }
                return next;
              });
            }}
            title={autoScroll ? "Auto-scroll enabled" : "Auto-scroll paused"}
            className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium flex items-center gap-1.5 border cadence-transition ${
              autoScroll
                ? "bg-white/12 border-white/20 text-white"
                : "bg-transparent border-white/10 text-white/60 hover:text-white hover:bg-white/10"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                autoScroll ? "bg-[var(--semantic-playing)]" : "bg-white/35"
              }`}
            />
            <span className="hidden sm:inline">Auto-Scroll</span>
          </button>

          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            disabled={!song || loading}
            title="Reload lyrics from folder"
            className="px-2 py-1 rounded-[7px] text-[11.5px] font-medium text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-40 flex items-center gap-1 cadence-transition"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Reload</span>
          </button>

          {!isOverlay && onExpandOverlay && (
            <button
              type="button"
              onClick={onExpandOverlay}
              title="Open Live Lyrics Overlay"
              className="px-2.5 py-1 rounded-[7px] bg-white/12 hover:bg-white/20 text-[11.5px] font-medium text-white flex items-center gap-1.5 cadence-transition"
            >
              <Maximize2 size={12} />
              <span className="hidden sm:inline">Full View</span>
            </button>
          )}

          {isOverlay && onCloseOverlay && (
            <button
              type="button"
              onClick={onCloseOverlay}
              title="Close Lyrics Overlay (Esc)"
              aria-label="Close Lyrics Overlay"
              className="p-1.5 rounded-[8px] bg-white/10 hover:bg-white/20 text-white cadence-transition"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Main Scroll Stage */}
      {!song ? (
        <div className="relative z-10 flex-1 flex items-center justify-center p-6 text-[14px] text-white/60">
          Play a song to view its lyrics.
        </div>
      ) : loading ? (
        <div className="relative z-10 flex-1 flex items-center justify-center p-6 text-[14px] text-white/60">
          Looking for lyrics…
        </div>
      ) : !lyrics.found ? (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[16px] font-semibold text-white/90">
            No lyrics found for this track
          </p>
          <p className="max-w-md text-[13px] text-white/60 leading-relaxed">
            Place a matching <span className="text-white/90">.lrc</span> or{" "}
            <span className="text-white/90">.txt</span> file in the song&apos;s folder (or a{" "}
            <span className="text-white/90">lyric/</span> or{" "}
            <span className="text-white/90">lyrics/</span> subfolder), or embed lyrics inside the
            audio tags.
          </p>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="mt-1 px-3.5 py-1.5 rounded-[8px] bg-white/15 hover:bg-white/25 border border-white/15 text-[12.5px] font-medium text-white flex items-center gap-1.5 cadence-transition"
          >
            <RefreshCw size={12} />
            Reload Lyrics
          </button>
        </div>
      ) : (
        <div className="relative z-10 flex-1 min-h-0 flex flex-col">
          <div
            ref={scrollContainerRef}
            onWheel={handleManualInteract}
            onTouchStart={handleManualInteract}
            onPointerDown={handleManualInteract}
            onScroll={handleScrollEvent}
            className={`lyrics-scroll-mask lyrics-scrollbar-hidden flex-1 min-h-0 overflow-y-auto px-6 md:px-12 ${
              isOverlay ? "py-[14vh]" : "py-12"
            }`}
          >
            <div className={`mx-auto text-center space-y-1.5 ${isOverlay ? "max-w-3xl" : "max-w-2xl"}`}>
              {lyrics.lines.map((line, i) =>
                line.text.length === 0 ? (
                  <div key={`sp-${i}`} className="h-4" aria-hidden="true" />
                ) : (
                  <p
                    key={`ln-${i}`}
                    className={`whitespace-pre-wrap font-medium text-white/92 ${
                      isOverlay
                        ? "text-[18px] md:text-[22px] leading-[1.75]"
                        : "text-[15px] md:text-[16.5px] leading-[1.75]"
                    }`}
                  >
                    {line.text}
                  </p>
                ),
              )}
            </div>
          </div>

          {showResumePill && autoScroll && (
            <button
              type="button"
              onClick={handleResumeAutoScroll}
              className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 backdrop-blur-md text-[12px] font-medium text-white shadow-lg cadence-transition"
            >
              Resume Auto-Scroll
            </button>
          )}
        </div>
      )}
    </div>
  );
}
