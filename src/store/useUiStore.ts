import { create } from "zustand";
import type { NavTab, Song } from "../types";
import { api } from "../lib/tauri";

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone: "info" | "success" | "warning" | "error";
}

export interface ContextMenuState {
  x: number;
  y: number;
  song: Song;
}

interface UiState {
  activeTab: NavTab;
  queueOpen: boolean;
  queueTab: "up-next" | "history";
  compactMode: boolean;
  lyricsOverlayOpen: boolean;
  selectedArtistId: number | null;
  selectedAlbumId: number | null;
  selectedFolderTarget: { folderId: number; relativeDir: string } | null;
  toasts: ToastMessage[];
  contextMenu: ContextMenuState | null;
  setActiveTab: (tab: NavTab) => void;
  setQueueOpen: (open: boolean) => void;
  toggleQueue: () => void;
  setQueueTab: (tab: "up-next" | "history") => void;
  setCompactMode: (compact: boolean) => Promise<void>;
  setLyricsOverlayOpen: (open: boolean) => void;
  toggleLyricsOverlay: () => void;
  openArtist: (artistId: number) => void;
  openAlbum: (albumId: number) => void;
  openFolderLocation: (folderId: number, relativeDir: string) => void;
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeTab: "home",
  queueOpen: true,
  queueTab: "up-next",
  compactMode: false,
  lyricsOverlayOpen: false,
  selectedArtistId: null,
  selectedAlbumId: null,
  selectedFolderTarget: null,
  toasts: [],
  contextMenu: null,

  setActiveTab: (tab) => set({ activeTab: tab }),
  setQueueOpen: (open) => set({ queueOpen: open }),
  toggleQueue: () => set((s) => ({ queueOpen: !s.queueOpen })),
  setQueueTab: (queueTab) => set({ queueTab }),
  setLyricsOverlayOpen: (lyricsOverlayOpen) => set({ lyricsOverlayOpen }),
  toggleLyricsOverlay: () => set((s) => ({ lyricsOverlayOpen: !s.lyricsOverlayOpen })),

  setCompactMode: async (compact) => {
    set({ compactMode: compact });
    try {
      await api.setCompactMode(compact);
    } catch {
      // ignore if window unavailable
    }
  },

  openArtist: (artistId) => set({ activeTab: "artists", selectedArtistId: artistId }),
  openAlbum: (albumId) => set({ activeTab: "albums", selectedAlbumId: albumId }),
  openFolderLocation: (folderId, relativeDir) =>
    set({ activeTab: "folders", selectedFolderTarget: { folderId, relativeDir } }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setContextMenu: (contextMenu) => set({ contextMenu }),
}));
