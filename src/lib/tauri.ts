import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AlbumSummary,
  AppSettings,
  ArtistSummary,
  ArtworkCacheStats,
  EqPreset,
  EqStatePayload,
  FolderNode,
  LibraryStats,
  MusicFolder,
  OutputDeviceInfo,
  PlaybackHistoryEntry,
  PlaybackStateSnapshot,
  Playlist,
  PlaylistSongItem,
  ScanProgress,
  SleepTimerState,
  Song,
  SongLyrics,
  SongQuery,
  VisualizerFrame,
} from "../types";

export function artworkToUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return convertFileSrc(path);
}

export async function pickMusicFolder(): Promise<string | null> {
  const res = await open({
    directory: true,
    multiple: false,
    title: "Select Music Folder",
  });
  return typeof res === "string" ? res : null;
}

export const api = {
  // Folders & Library
  addMusicFolder: (path: string) => invoke<MusicFolder>("add_music_folder", { path }),
  removeMusicFolder: (folderId: number) => invoke<void>("remove_music_folder", { folderId }),
  getMusicFolders: () => invoke<MusicFolder[]>("get_music_folders"),
  scanFolder: (folderId: number) => invoke<void>("scan_folder", { folderId }),
  scanAllFolders: () => invoke<void>("scan_all_folders"),
  getSongs: (query: SongQuery = {}) => invoke<Song[]>("get_songs", { query }),
  getFolderTree: () => invoke<FolderNode[]>("get_folder_tree"),
  getArtists: () => invoke<ArtistSummary[]>("get_artists"),
  getAlbums: () => invoke<AlbumSummary[]>("get_albums"),
  getRecentlyPlayed: (limit = 18) => invoke<Song[]>("get_recently_played", { limit }),
  getRecentlyAdded: (limit = 20) => invoke<Song[]>("get_recently_added", { limit }),
  getPlaybackHistory: (limit = 40) => invoke<PlaybackHistoryEntry[]>("get_playback_history", { limit }),
  getLibraryStats: () => invoke<LibraryStats>("get_library_stats"),
  cleanupMissingSongs: () => invoke<number>("cleanup_missing_songs"),
  getArtworkCacheStats: () => invoke<ArtworkCacheStats>("get_artwork_cache_stats"),
  clearArtworkCache: () => invoke<number>("clear_artwork_cache"),

  // Playback
  playSong: (songId: number) => invoke<void>("play_song", { songId }),
  playQueue: (songIds: number[], startIndex = 0) =>
    invoke<void>("play_queue", { songIds, startIndex }),
  jumpToQueuePos: (orderPos: number) => invoke<void>("jump_to_queue_pos", { orderPos }),
  togglePlayPause: () => invoke<void>("toggle_play_pause"),
  pausePlayback: () => invoke<void>("pause_playback"),
  resumePlayback: () => invoke<void>("resume_playback"),
  stopPlayback: () => invoke<void>("stop_playback"),
  nextTrack: () => invoke<void>("next_track"),
  previousTrack: () => invoke<void>("previous_track"),
  seekTo: (positionMs: number) => invoke<void>("seek_to", { positionMs }),
  setVolume: (volume: number) => invoke<void>("set_volume", { volume }),
  setMuted: (muted: boolean) => invoke<void>("set_muted", { muted }),
  setShuffle: (shuffle: boolean) => invoke<void>("set_shuffle", { shuffle }),
  setRepeatMode: (mode: "off" | "all" | "one") => invoke<void>("set_repeat_mode", { mode }),
  getPlaybackState: () => invoke<PlaybackStateSnapshot>("get_playback_state"),
  getOutputDevices: () => invoke<OutputDeviceInfo[]>("get_output_devices"),
  setOutputDevice: (deviceName: string | null) =>
    invoke<void>("set_output_device", { deviceName }),
  addToQueue: (songIds: number[]) => invoke<void>("add_to_queue", { songIds }),
  playNextInQueue: (songIds: number[]) => invoke<void>("play_next_in_queue", { songIds }),
  removeFromQueue: (queueIndex: number) => invoke<void>("remove_from_queue", { queueIndex }),
  setVisualizerEnabled: (enabled: boolean) => invoke<void>("set_visualizer_enabled", { enabled }),
  getSongLyrics: (songId: number) => invoke<SongLyrics>("get_song_lyrics", { songId }),

  // Equalizer
  getEqState: () => invoke<EqStatePayload>("get_eq_state"),
  setEqEnabled: (enabled: boolean) => invoke<EqStatePayload>("set_eq_enabled", { enabled }),
  setEqMode: (mode: "5band" | "10band") => invoke<EqStatePayload>("set_eq_mode", { mode }),
  setEqPreamp: (preampDb: number) => invoke<EqStatePayload>("set_eq_preamp", { preampDb }),
  setEqBand: (bandIndex: number, gainDb: number) =>
    invoke<EqStatePayload>("set_eq_band", { bandIndex, gainDb }),
  setEqBands: (preampDb: number, bandsDb: number[]) =>
    invoke<EqStatePayload>("set_eq_bands", { preampDb, bandsDb }),
  resetEq: () => invoke<EqStatePayload>("reset_eq"),
  getEqPresets: () => invoke<EqPreset[]>("get_eq_presets"),
  applyEqPreset: (presetName: string) =>
    invoke<EqStatePayload>("apply_eq_preset", { presetName }),
  saveCustomEqPreset: (name: string) => invoke<EqPreset>("save_custom_eq_preset", { name }),
  renameCustomEqPreset: (presetId: number, newName: string) =>
    invoke<void>("rename_custom_eq_preset", { presetId, newName }),
  deleteCustomEqPreset: (presetId: number) =>
    invoke<void>("delete_custom_eq_preset", { presetId }),

  // Playlists
  getPlaylists: () => invoke<Playlist[]>("get_playlists"),
  createPlaylist: (name: string, description?: string) =>
    invoke<Playlist>("create_playlist", { name, description: description ?? null }),
  renamePlaylist: (playlistId: number, name: string) =>
    invoke<void>("rename_playlist", { playlistId, name }),
  deletePlaylist: (playlistId: number) => invoke<void>("delete_playlist", { playlistId }),
  getPlaylistSongs: (playlistId: number) =>
    invoke<PlaylistSongItem[]>("get_playlist_songs", { playlistId }),
  addSongsToPlaylist: (playlistId: number, songIds: number[]) =>
    invoke<void>("add_songs_to_playlist", { playlistId, songIds }),
  removeSongFromPlaylist: (playlistId: number, entryId: number) =>
    invoke<void>("remove_song_from_playlist", { playlistId, entryId }),
  reorderPlaylistSongs: (playlistId: number, orderedEntryIds: number[]) =>
    invoke<void>("reorder_playlist_songs", { playlistId, orderedEntryIds }),

  // Settings & Window
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) => invoke<AppSettings>("update_settings", { settings }),
  setCompactMode: (compact: boolean) => invoke<void>("set_compact_mode", { compact }),
  toggleDesktopWidget: () => invoke<boolean>("toggle_desktop_widget"),
  setDesktopWidgetVisible: (visible: boolean) =>
    invoke<boolean>("set_desktop_widget_visible", { visible }),
  isDesktopWidgetVisible: () => invoke<boolean>("is_desktop_widget_visible"),
  showMainWindow: () => invoke<void>("show_main_window"),
  quitApp: () => invoke<void>("quit_app"),

  // Sleep Mode Timer
  getSleepTimer: () => invoke<SleepTimerState>("get_sleep_timer"),
  setSleepTimerMinutes: (minutes: number) =>
    invoke<SleepTimerState>("set_sleep_timer_minutes", { minutes }),
  setSleepTimerSongs: (songs: number) =>
    invoke<SleepTimerState>("set_sleep_timer_songs", { songs }),
  cancelSleepTimer: () => invoke<SleepTimerState>("cancel_sleep_timer"),
  dismissSleepTimerTriggered: () => invoke<SleepTimerState>("dismiss_sleep_timer_triggered"),
};

export const events = {
  onAudioState: (cb: (snap: PlaybackStateSnapshot) => void): Promise<UnlistenFn> =>
    listen<PlaybackStateSnapshot>("audio:state", (e) => cb(e.payload)),
  onAudioPosition: (
    cb: (pos: { positionMs: number; durationMs: number }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ positionMs: number; durationMs: number }>("audio:position", (e) => cb(e.payload)),
  onVisualizer: (cb: (frame: VisualizerFrame) => void): Promise<UnlistenFn> =>
    listen<VisualizerFrame>("audio:visualizer", (e) => cb(e.payload)),
  onAudioError: (cb: (err: { songId: number; message: string }) => void): Promise<UnlistenFn> =>
    listen<{ songId: number; message: string }>("audio:error", (e) => cb(e.payload)),
  onScanProgress: (cb: (p: ScanProgress) => void): Promise<UnlistenFn> =>
    listen<ScanProgress>("scanner:progress", (e) => cb(e.payload)),
  onScanComplete: (
    cb: (sum: { added: number; updated: number; missing: number; issues: number }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ added: number; updated: number; missing: number; issues: number }>(
      "scanner:complete",
      (e) => cb(e.payload),
    ),
  onSleepTimer: (cb: (st: SleepTimerState) => void): Promise<UnlistenFn> =>
    listen<SleepTimerState>("audio:sleep-timer", (e) => cb(e.payload)),
};
