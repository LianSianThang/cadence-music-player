import { useEffect, useRef, useState } from "react";
import { Clock, Disc3, Moon, X } from "lucide-react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";

interface Props {
  open: boolean;
  onClose: () => void;
}

const MINUTE_PRESETS = [5, 10, 15, 30, 45, 60];
const SONG_PRESETS = [1, 2, 3, 5, 10];

export function formatSleepClock(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function SleepTimerPopover({ open, onClose }: Props) {
  const sleepTimer = usePlayerStore((s) => s.sleepTimer);
  const setSleepTimerMinutes = usePlayerStore((s) => s.setSleepTimerMinutes);
  const setSleepTimerSongs = usePlayerStore((s) => s.setSleepTimerSongs);
  const cancelSleepTimer = usePlayerStore((s) => s.cancelSleepTimer);
  const pushToast = useUiStore((s) => s.pushToast);

  const [tab, setTab] = useState<"minutes" | "songs">("minutes");
  const [customMinutes, setCustomMinutes] = useState("20");
  const [customSongs, setCustomSongs] = useState("3");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open, onClose]);

  if (!open) return null;

  const startMinutes = async (mins: number) => {
    const clean = Math.max(1, Math.min(480, Math.round(mins)));
    await setSleepTimerMinutes(clean);
    pushToast({
      title: "Sleep Mode Scheduled",
      detail: `Music will pause in ${clean} min`,
      tone: "info",
    });
    onClose();
  };

  const startSongs = async (count: number) => {
    const clean = Math.max(1, Math.min(999, Math.round(count)));
    await setSleepTimerSongs(clean);
    pushToast({
      title: "Sleep Mode Scheduled",
      detail: `Music will pause after ${clean} song${clean === 1 ? "" : "s"}`,
      tone: "info",
    });
    onClose();
  };

  return (
    <div
      ref={ref}
      style={{ boxShadow: "var(--shadow-popover)" }}
      className="absolute bottom-[96px] right-4 z-50 w-80 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] p-4 text-[var(--text-primary)]"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Moon size={15} className="text-[var(--accent-primary)]" />
          <span className="text-[13.5px] font-semibold">Sleep Mode Timer</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <X size={14} />
        </button>
      </div>

      {sleepTimer.active && (
        <div className="mb-3 p-2.5 rounded-[10px] bg-[var(--accent-soft)] border border-[var(--accent-primary)]/40 flex items-center justify-between">
          <div className="text-[12px]">
            <div className="font-semibold text-[var(--accent-primary)]">Active Timer</div>
            <div className="text-[var(--text-primary)] tabular-nums">
              {sleepTimer.mode === "minutes"
                ? `Pausing in ${formatSleepClock(sleepTimer.remainingSecs)}`
                : `Pausing after ${sleepTimer.remainingSongs} song${
                    sleepTimer.remainingSongs === 1 ? "" : "s"
                  }`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void cancelSleepTimer()}
            className="px-2.5 py-1 rounded-[7px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11.5px] font-medium hover:text-[var(--semantic-error)]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-[9px] bg-[var(--bg-canvas)] mb-3">
        <button
          type="button"
          onClick={() => setTab("minutes")}
          className={`py-1.5 rounded-[7px] text-[12px] font-medium flex items-center justify-center gap-1.5 cadence-transition ${
            tab === "minutes"
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Clock size={13} /> By Minutes
        </button>
        <button
          type="button"
          onClick={() => setTab("songs")}
          className={`py-1.5 rounded-[7px] text-[12px] font-medium flex items-center justify-center gap-1.5 cadence-transition ${
            tab === "songs"
              ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Disc3 size={13} /> By Songs
        </button>
      </div>

      {tab === "minutes" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {MINUTE_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => void startMinutes(m)}
                className="py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] hover:border-[var(--accent-primary)] text-[12px] font-medium tabular-nums cadence-transition"
              >
                {m} min
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={480}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const n = parseInt(customMinutes, 10);
                  if (!Number.isNaN(n) && n > 0) void startMinutes(n);
                }
              }}
              className="w-24 px-2.5 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <span className="text-[12px] text-[var(--text-muted)]">min</span>
            <button
              type="button"
              onClick={() => {
                const n = parseInt(customMinutes, 10);
                if (!Number.isNaN(n) && n > 0) void startMinutes(n);
              }}
              className="flex-1 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12px] font-semibold hover:brightness-110"
            >
              Start
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {SONG_PRESETS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void startSongs(s)}
                className="py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] hover:border-[var(--accent-primary)] text-[12px] font-medium tabular-nums cadence-transition"
              >
                {s === 1 ? "1 (End)" : `${s} songs`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={999}
              value={customSongs}
              onChange={(e) => setCustomSongs(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const n = parseInt(customSongs, 10);
                  if (!Number.isNaN(n) && n > 0) void startSongs(n);
                }
              }}
              className="w-24 px-2.5 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12.5px] tabular-nums focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <span className="text-[12px] text-[var(--text-muted)]">songs</span>
            <button
              type="button"
              onClick={() => {
                const n = parseInt(customSongs, 10);
                if (!Number.isNaN(n) && n > 0) void startSongs(n);
              }}
              className="flex-1 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12px] font-semibold hover:brightness-110"
            >
              Start
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
