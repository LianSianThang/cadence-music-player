import { FolderPlus, HardDrive, Music2, ShieldCheck, Sliders } from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { useUiStore } from "../store/useUiStore";

export function EmptyLibraryOnboarding() {
  const addFolderWithPicker = useLibraryStore((s) => s.addFolderWithPicker);
  const pushToast = useUiStore((s) => s.pushToast);

  const handleSelectFolder = async () => {
    try {
      const added = await addFolderWithPicker();
      if (added) {
        pushToast({
          title: "Scanning Music Folder",
          detail: added.name,
          tone: "info",
        });
      }
    } catch (e) {
      pushToast({
        title: "Could not add folder",
        detail: String(e),
        tone: "error",
      });
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="max-w-xl w-full rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-8">
        <div className="w-12 h-12 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center mb-5">
          <Music2 size={24} />
        </div>

        <h1 className="heading-tight text-[24px] font-semibold text-[var(--text-primary)]">
          Welcome to Cadence
        </h1>
        <p className="mt-2 text-[14px] text-[var(--text-secondary)] leading-relaxed">
          Select a local music folder on your computer to scan and organize your library. Cadence
          plays everything offline using a native Rust audio engine and never moves, renames, or
          modifies your original music files.
        </p>

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-[10px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <HardDrive size={16} className="text-[var(--accent-primary)] mb-1.5" />
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              100% Local & Offline
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              MP3, FLAC, WAV, AAC/M4A, OGG, OPUS, WMA
            </div>
          </div>
          <div className="p-3 rounded-[10px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <Sliders size={16} className="text-[var(--accent-primary)] mb-1.5" />
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              True Biquad EQ
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              5 & 10-band real-time DSP with anti-clipping
            </div>
          </div>
          <div className="p-3 rounded-[10px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <ShieldCheck size={16} className="text-[var(--accent-primary)] mb-1.5" />
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              Read-Only Library
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Preserves your exact folder hierarchy
            </div>
          </div>
        </div>

        <div className="mt-7 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSelectFolder()}
            className="px-5 py-2.5 rounded-[10px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[13.5px] font-semibold flex items-center gap-2 hover:brightness-110 cadence-transition cursor-pointer"
          >
            <FolderPlus size={17} />
            Select Music Folder
          </button>
          <span className="text-[12px] text-[var(--text-muted)]">
            You can add multiple folders anytime.
          </span>
        </div>
      </div>
    </div>
  );
}
