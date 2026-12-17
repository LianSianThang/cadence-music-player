import { create } from "zustand";
import type {
  AlbumSummary,
  ArtistSummary,
  FolderNode,
  LibraryStats,
  MusicFolder,
  ScanProgress,
  Song,
  SongQuery,
  SortBy,
  SortDir,
} from "../types";
import { api, pickMusicFolder } from "../lib/tauri";

interface LibraryState {
  folders: MusicFolder[];
  folderTree: FolderNode[];
  songs: Song[];
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  recentlyPlayed: Song[];
  recentlyAdded: Song[];
  stats: LibraryStats | null;
  scanProgress: ScanProgress | null;
  isScanning: boolean;
  loading: boolean;
  search: string;
  sortBy: SortBy;
  sortDir: SortDir;
  statusFilter: "all" | "ok" | "issues";

  setSearch: (search: string) => void;
  setSort: (sortBy: SortBy, sortDir?: SortDir) => void;
  setStatusFilter: (statusFilter: "all" | "ok" | "issues") => void;
  setScanProgress: (progress: ScanProgress | null) => void;

  refreshAll: () => Promise<void>;
  refreshSongs: (overrideQuery?: SongQuery) => Promise<void>;
  addFolderWithPicker: () => Promise<MusicFolder | null>;
  removeFolder: (folderId: number) => Promise<void>;
  scanFolder: (folderId: number) => Promise<void>;
  scanAllFolders: () => Promise<void>;
  cleanupMissing: () => Promise<number>;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  folders: [],
  folderTree: [],
  songs: [],
  artists: [],
  albums: [],
  recentlyPlayed: [],
  recentlyAdded: [],
  stats: null,
  scanProgress: null,
  isScanning: false,
  loading: false,
  search: "",
  sortBy: "title",
  sortDir: "asc",
  statusFilter: "all",

  setSearch: (search) => {
    set({ search });
    void get().refreshSongs();
  },

  setSort: (sortBy, sortDir) => {
    const cur = get();
    const nextDir: SortDir =
      sortDir ?? (cur.sortBy === sortBy && cur.sortDir === "asc" ? "desc" : "asc");
    set({ sortBy, sortDir: nextDir });
    void get().refreshSongs();
  },

  setStatusFilter: (statusFilter) => {
    set({ statusFilter });
    void get().refreshSongs();
  },

  setScanProgress: (progress) => {
    if (!progress || progress.phase === "complete") {
      set({ scanProgress: progress, isScanning: false });
    } else {
      set({ scanProgress: progress, isScanning: true });
    }
  },

  refreshAll: async () => {
    set({ loading: true });
    try {
      const { search, sortBy, sortDir, statusFilter } = get();
      const [
        folders,
        folderTree,
        songs,
        artists,
        albums,
        recentlyPlayed,
        recentlyAdded,
        stats,
      ] = await Promise.all([
        api.getMusicFolders(),
        api.getFolderTree(),
        api.getSongs({ search, sortBy, sortDir, statusFilter }),
        api.getArtists(),
        api.getAlbums(),
        api.getRecentlyPlayed(16),
        api.getRecentlyAdded(20),
        api.getLibraryStats(),
      ]);
      set({
        folders,
        folderTree,
        songs,
        artists,
        albums,
        recentlyPlayed,
        recentlyAdded,
        stats,
        loading: false,
      });
    } catch {
      set({ loading: false });
    }
  },

  refreshSongs: async (overrideQuery) => {
    try {
      const { search, sortBy, sortDir, statusFilter } = get();
      const songs = await api.getSongs(
        overrideQuery ?? { search, sortBy, sortDir, statusFilter },
      );
      set({ songs });
    } catch {
      // ignore
    }
  },

  addFolderWithPicker: async () => {
    const path = await pickMusicFolder();
    if (!path) return null;
    const folder = await api.addMusicFolder(path);
    set({ isScanning: true });
    await get().refreshAll();
    return folder;
  },

  removeFolder: async (folderId) => {
    await api.removeMusicFolder(folderId);
    await get().refreshAll();
  },

  scanFolder: async (folderId) => {
    set({ isScanning: true });
    await api.scanFolder(folderId);
  },

  scanAllFolders: async () => {
    set({ isScanning: true });
    await api.scanAllFolders();
  },

  cleanupMissing: async () => {
    const count = await api.cleanupMissingSongs();
    await get().refreshAll();
    return count;
  },
}));
