import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Play,
  RefreshCw,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useLibraryStore } from "../store/useLibraryStore";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";
import { api } from "../lib/tauri";
import type { FolderNode, Song } from "../types";
import { SongTable } from "../components/SongTable";
import { EmptyLibraryOnboarding } from "../components/EmptyLibraryOnboarding";

export function FoldersView() {
  const folders = useLibraryStore((s) => s.folders);
  const folderTree = useLibraryStore((s) => s.folderTree);
  const isScanning = useLibraryStore((s) => s.isScanning);
  const addFolderWithPicker = useLibraryStore((s) => s.addFolderWithPicker);
  const scanFolder = useLibraryStore((s) => s.scanFolder);
  const removeFolder = useLibraryStore((s) => s.removeFolder);

  const selectedFolderTarget = useUiStore((s) => s.selectedFolderTarget);
  const pushToast = useUiStore((s) => s.pushToast);

  const playSongs = usePlayerStore((s) => s.playSongs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [selectedRelDir, setSelectedRelDir] = useState<string>("");
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [folderSongs, setFolderSongs] = useState<Song[]>([]);

  useEffect(() => {
    if (selectedFolderTarget) {
      setSelectedFolderId(selectedFolderTarget.folderId);
      setSelectedRelDir(selectedFolderTarget.relativeDir);
    } else if (selectedFolderId === null && folderTree.length > 0) {
      setSelectedFolderId(folderTree[0].folderId);
      setSelectedRelDir("");
      setExpandedKeys((prev) => ({ ...prev, [`${folderTree[0].folderId}:`]: true }));
    }
  }, [selectedFolderTarget, folderTree, selectedFolderId]);

  useEffect(() => {
    if (selectedFolderId === null) {
      setFolderSongs([]);
      return;
    }
    void api
      .getSongs({
        folderId: selectedFolderId,
        relativeDir: selectedRelDir,
        includeSubfolders,
        sortBy: "track_number",
        sortDir: "asc",
      })
      .then(setFolderSongs)
      .catch(() => setFolderSongs([]));
  }, [selectedFolderId, selectedRelDir, includeSubfolders, folders]);

  if (folders.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderNode = (node: FolderNode, depth: number) => {
    const key = `${node.folderId}:${node.relativeDir}`;
    const isExpanded = !!expandedKeys[key] || depth === 0;
    const isSelected =
      selectedFolderId === node.folderId && selectedRelDir === node.relativeDir;
    const hasChildren = node.children.length > 0;

    return (
      <div key={key}>
        <div
          onClick={() => {
            setSelectedFolderId(node.folderId);
            setSelectedRelDir(node.relativeDir);
          }}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-[7px] text-[12.5px] cursor-pointer cadence-transition ${
            isSelected
              ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(key);
              }}
              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          ) : (
            <span className="w-4" />
          )}
          {isSelected ? <FolderOpen size={14} className="shrink-0" /> : <Folder size={14} className="shrink-0" />}
          <span className="truncate flex-1">{node.name}</span>
          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
            {node.songCount}
          </span>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-0.5 mt-0.5">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const activeRoot = folders.find((f) => f.id === selectedFolderId);

  return (
    <div className="flex-1 flex min-h-0">
      {/* Left Folder Hierarchy Tree */}
      <div className="w-[270px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 flex flex-col min-h-0">
        <div className="p-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="section-micro">Folders</span>
          <button
            type="button"
            onClick={() => void addFolderWithPicker()}
            title="Add Music Folder"
            className="p-1.5 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cadence-transition"
          >
            <FolderPlus size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {folderTree.map((root) => renderNode(root, 0))}
        </div>
      </div>

      {/* Right Folder Contents */}
      <div className="flex-1 flex flex-col min-h-0 p-6 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="min-w-0">
            <h1 className="heading-tight text-[20px] font-semibold text-[var(--text-primary)] truncate">
              {selectedRelDir ? selectedRelDir.split("/").pop() : activeRoot?.name ?? "Folders"}
            </h1>
            <p className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">
              {activeRoot?.path}
              {selectedRelDir ? `\\${selectedRelDir.replace(/\//g, "\\")}` : ""} ·{" "}
              {folderSongs.length} tracks
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] mr-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSubfolders}
                onChange={(e) => setIncludeSubfolders(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              Include subfolders
            </label>

            <button
              type="button"
              disabled={folderSongs.length === 0}
              onClick={() => void playSongs(folderSongs, 0)}
              className="px-3.5 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Play size={13} fill="currentColor" /> Play
            </button>

            <button
              type="button"
              disabled={folderSongs.length === 0}
              onClick={async () => {
                if (!shuffle) await toggleShuffle();
                await playSongs(folderSongs, 0);
              }}
              className="px-3 py-1.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 disabled:opacity-40 hover:bg-[var(--bg-elevated)]"
            >
              <Shuffle size={13} /> Shuffle
            </button>

            {activeRoot && (
              <>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => void scanFolder(activeRoot.id)}
                  title="Rescan this root folder"
                  className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw size={14} className={isScanning ? "animate-spin" : ""} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await removeFolder(activeRoot.id);
                    setSelectedFolderId(null);
                    pushToast({
                      title: "Removed folder from library",
                      detail: "Original files on disk were not modified.",
                      tone: "info",
                    });
                  }}
                  title="Remove folder from library (does not delete files)"
                  className="p-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        </div>

        <SongTable songs={folderSongs} emptyMessage="No audio files in this folder." />
      </div>
    </div>
  );
}
