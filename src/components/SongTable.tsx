import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AlertTriangle, FileX2, MoreHorizontal, Play, Ban } from "lucide-react";
import type { Song } from "../types";
import { formatAudioBadge, formatDuration } from "../lib/format";
import { ArtworkImage } from "./ArtworkImage";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";

interface Props {
  songs: Song[];
  onPlayIndex?: (index: number) => void;
  showAlbum?: boolean;
  showTrackNum?: boolean;
  emptyMessage?: string;
}

export function SongTable({
  songs,
  onPlayIndex,
  showAlbum = true,
  showTrackNum = true,
  emptyMessage = "No tracks match your current filter.",
}: Props) {
  const parentRef = useRef<HTMLDivElement>(null);
  const currentSong = usePlayerStore((s) => s.currentSong);
  const status = usePlayerStore((s) => s.status);
  const playSongs = usePlayerStore((s) => s.playSongs);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setContextMenu = useUiStore((s) => s.setContextMenu);

  const rowVirtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 12,
  });

  const handlePlayRow = (idx: number, song: Song) => {
    if (song.status !== "ok") return;
    if (currentSong?.id === song.id) {
      void togglePlayPause();
      return;
    }
    if (onPlayIndex) {
      onPlayIndex(idx);
    } else {
      void playSongs(songs, idx);
    }
  };

  if (songs.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center py-16 text-sm text-[var(--text-muted)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header Row */}
      <div
        className="grid items-center px-3 h-9 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] border-b border-[var(--border-subtle)] shrink-0"
        style={{
          gridTemplateColumns: showAlbum
            ? "44px minmax(200px, 2fr) minmax(140px, 1.2fr) 110px 72px 36px"
            : "44px minmax(220px, 2fr) 110px 72px 36px",
        }}
      >
        <div className="text-center">#</div>
        <div>Title / Artist</div>
        {showAlbum && <div>Album</div>}
        <div className="text-right pr-2">Format</div>
        <div className="text-right pr-2">Time</div>
        <div />
      </div>

      {/* Virtualized Rows */}
      <div ref={parentRef} className="flex-1 overflow-y-auto overflow-x-hidden">
        <div
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {rowVirtualizer.getVirtualItems().map((vRow) => {
            const idx = vRow.index;
            const song = songs[idx];
            const isCurrent = currentSong?.id === song.id;
            const isPlaying = isCurrent && status === "playing";
            const isDisabled = song.status !== "ok";
            const badge = formatAudioBadge(song.format, song.sampleRate, song.bitrateKbps);

            return (
              <div
                key={song.id}
                onDoubleClick={() => handlePlayRow(idx, song)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY, song });
                }}
                title={isDisabled ? song.statusDetail ?? `Unavailable (${song.status})` : undefined}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: `${vRow.size}px`,
                  transform: `translateY(${vRow.start}px)`,
                  gridTemplateColumns: showAlbum
                    ? "44px minmax(200px, 2fr) minmax(140px, 1.2fr) 110px 72px 36px"
                    : "44px minmax(220px, 2fr) 110px 72px 36px",
                }}
                className={`group grid items-center px-3 border-b border-[var(--border-subtle)] cadence-transition ${
                  isDisabled
                    ? "opacity-55 cursor-not-allowed"
                    : isCurrent
                      ? "bg-[var(--bg-elevated)]"
                      : "hover:bg-[var(--surface-hover)] cursor-pointer"
                }`}
              >
                {/* Index / Play / Equalizer Bars */}
                <div className="flex items-center justify-center tabular-nums text-xs">
                  {isDisabled ? (
                    song.status === "missing" ? (
                      <FileX2 size={14} className="text-[var(--semantic-warning)]" />
                    ) : song.status === "unsupported" ? (
                      <Ban size={14} className="text-[var(--text-muted)]" />
                    ) : (
                      <AlertTriangle size={14} className="text-[var(--semantic-error)]" />
                    )
                  ) : (
                    <>
                      {isPlaying ? (
                        <div className="flex items-end gap-[2px] h-3.5 group-hover:hidden">
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[var(--semantic-playing)] rounded-full" />
                        </div>
                      ) : (
                        <span
                          className={`group-hover:hidden ${
                            isCurrent
                              ? "text-[var(--accent-primary)] font-semibold"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {showTrackNum && song.trackNumber ? song.trackNumber : idx + 1}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayRow(idx, song);
                        }}
                        aria-label={`Play ${song.title}`}
                        className="hidden group-hover:flex w-7 h-7 rounded-full items-center justify-center bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:scale-105 cadence-transition"
                      >
                        <Play size={12} fill="currentColor" className="ml-0.5" />
                      </button>
                    </>
                  )}
                </div>

                {/* Cover + Title + Artist */}
                <div className="flex items-center gap-3 min-w-0 pr-3">
                  <ArtworkImage
                    path={song.artworkPath}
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
                      {song.title}
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)] truncate flex items-center gap-1.5">
                      <span className="truncate">{song.artist}</span>
                      {isDisabled && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase ${
                            song.status === "missing"
                              ? "bg-[rgba(251,191,36,0.14)] text-[var(--semantic-warning)]"
                              : "bg-[rgba(248,113,113,0.14)] text-[var(--semantic-error)]"
                          }`}
                        >
                          {song.status}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Album */}
                {showAlbum && (
                  <div className="text-[12.5px] text-[var(--text-secondary)] truncate pr-3">
                    {song.album}
                  </div>
                )}

                {/* Format / Sample Rate Badge */}
                <div className="text-right pr-2">
                  <span className="inline-block px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-medium tabular-nums bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                    {badge}
                  </span>
                </div>

                {/* Duration */}
                <div className="text-right pr-2 text-[12px] tabular-nums text-[var(--text-secondary)]">
                  {formatDuration(song.durationMs)}
                </div>

                {/* Context Menu Button */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setContextMenu({ x: rect.left - 140, y: rect.bottom + 4, song });
                    }}
                    aria-label="Track actions"
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] cadence-transition"
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
