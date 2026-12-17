import { create } from "zustand";
import type { Playlist, PlaylistSongItem } from "../types";
import { api } from "../lib/tauri";

interface PlaylistState {
  playlists: Playlist[];
  activePlaylistId: number | null;
  activeSongs: PlaylistSongItem[];
  loading: boolean;

  loadPlaylists: () => Promise<void>;
  selectPlaylist: (id: number | null) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  renamePlaylist: (id: number, name: string) => Promise<void>;
  deletePlaylist: (id: number) => Promise<void>;
  addSongs: (playlistId: number, songIds: number[]) => Promise<void>;
  removeSong: (playlistId: number, entryId: number) => Promise<void>;
  reorderSongs: (playlistId: number, orderedEntryIds: number[]) => Promise<void>;
}

export const usePlaylistStore = create<PlaylistState>((set, get) => ({
  playlists: [],
  activePlaylistId: null,
  activeSongs: [],
  loading: false,

  loadPlaylists: async () => {
    try {
      const playlists = await api.getPlaylists();
      set({ playlists });
      const curId = get().activePlaylistId;
      if (curId && playlists.some((p) => p.id === curId)) {
        await get().selectPlaylist(curId);
      } else if (playlists.length > 0 && curId === null) {
        await get().selectPlaylist(playlists[0].id);
      } else if (playlists.length === 0) {
        set({ activePlaylistId: null, activeSongs: [] });
      }
    } catch {
      // ignore
    }
  },

  selectPlaylist: async (id) => {
    set({ activePlaylistId: id });
    if (id === null) {
      set({ activeSongs: [] });
      return;
    }
    set({ loading: true });
    try {
      const activeSongs = await api.getPlaylistSongs(id);
      set({ activeSongs, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  createPlaylist: async (name, description) => {
    const created = await api.createPlaylist(name, description);
    await get().loadPlaylists();
    await get().selectPlaylist(created.id);
    return created;
  },

  renamePlaylist: async (id, name) => {
    await api.renamePlaylist(id, name);
    await get().loadPlaylists();
  },

  deletePlaylist: async (id) => {
    await api.deletePlaylist(id);
    if (get().activePlaylistId === id) {
      set({ activePlaylistId: null, activeSongs: [] });
    }
    await get().loadPlaylists();
  },

  addSongs: async (playlistId, songIds) => {
    await api.addSongsToPlaylist(playlistId, songIds);
    await get().loadPlaylists();
    if (get().activePlaylistId === playlistId) {
      await get().selectPlaylist(playlistId);
    }
  },

  removeSong: async (playlistId, entryId) => {
    await api.removeSongFromPlaylist(playlistId, entryId);
    await get().loadPlaylists();
    if (get().activePlaylistId === playlistId) {
      await get().selectPlaylist(playlistId);
    }
  },

  reorderSongs: async (playlistId, orderedEntryIds) => {
    // Optimistically update order
    const current = get().activeSongs;
    const byId = new Map(current.map((item) => [item.entryId, item]));
    const reordered = orderedEntryIds
      .map((eid, idx) => {
        const found = byId.get(eid);
        return found ? { ...found, position: idx } : null;
      })
      .filter((x): x is PlaylistSongItem => x !== null);
    set({ activeSongs: reordered });
    await api.reorderPlaylistSongs(playlistId, orderedEntryIds);
  },
}));
