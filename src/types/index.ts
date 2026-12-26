export type NavTab =
  | "home"
  | "library"
  | "folders"
  | "artists"
  | "albums"
  | "playlists"
  | "equalizer"
  | "now-playing"
  | "settings";

export type SongStatus = "ok" | "missing" | "unsupported" | "corrupted";

export interface MusicFolder {
  id: number;
  path: string;
  name: string;
  addedAt: number;
  lastScannedAt: number | null;
  songCount: number;
}

export interface Song {
  id: number;
  folderId: number;
  filePath: string;
  relativeDir: string;
  fileName: string;
  format: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  artistId: number | null;
  albumId: number | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genre: string | null;
  durationMs: number;
  bitrateKbps: number | null;
  sampleRate: number | null;
  channels: number | null;
  fileSize: number;
  modifiedTime: number;
  artworkHash: string | null;
  artworkPath: string | null;
  status: SongStatus;
  statusDetail: string | null;
  playCount: number;
  lastPlayedAt: number | null;
  dateAdded: number;
}

export interface ArtistSummary {
  id: number;
  name: string;
  albumCount: number;
  songCount: number;
  totalDurationMs: number;
  artworkPath: string | null;
}

export interface AlbumSummary {
  id: number;
  title: string;
  artistId: number;
  artistName: string;
  year: number | null;
  songCount: number;
  totalDurationMs: number;
  artworkPath: string | null;
}

export interface FolderNode {
  folderId: number;
  name: string;
  relativeDir: string;
  fullPath: string;
  songCount: number;
  directSongCount: number;
  children: FolderNode[];
}

export interface Playlist {
  id: number;
  name: string;
  description: string | null;
  createdAt: number;
  updatedAt: number;
  songCount: number;
  totalDurationMs: number;
  artworkPath: string | null;
}

export interface PlaylistSongItem {
  entryId: number;
  playlistId: number;
  position: number;
  addedAt: number;
  song: Song;
}

export type EqMode = "5band" | "10band";

export interface EqSettings {
  enabled: boolean;
  mode: EqMode;
  preampDb: number;
  bandsDb: number[];
  activePreset: string;
}

export interface EqStatePayload {
  settings: EqSettings;
  responseCurve: number[];
}

export interface EqPreset {
  id: number;
  name: string;
  isBuiltin: boolean;
  mode: EqMode;
  preamp: number;
  bands: number[];
  createdAt: number;
  updatedAt: number;
}

export type RepeatMode = "off" | "all" | "one";
export type VisualizerMode = "off" | "bars" | "analyzer" | "waveform" | "lyrics";

export interface LyricLine {
  timeMs: number | null;
  text: string;
}

export interface SongLyrics {
  found: boolean;
  synced: boolean;
  source: "lrc" | "txt" | "embedded" | null;
  sourcePath: string | null;
  lines: LyricLine[];
}

export interface PlaybackStateSnapshot {
  status: "stopped" | "playing" | "paused";
  currentSong: Song | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  queue: Song[];
  queueIndex: number | null;
  playOrder: number[];
  orderPos: number | null;
  outputDevice: string | null;
  gapless: boolean;
}

export interface OutputDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface VisualizerFrame {
  bars: number[];
  waveform: number[];
  peakL: number;
  peakR: number;
}

export interface AppSettings {
  theme: "dark" | "light";
  startupView: "home" | "library" | "folders" | "playlists";
  scanOnStartup: boolean;
  minimizeToTray: boolean;
  defaultVolume: number;
  outputDevice: string | null;
  gaplessPlayback: boolean;
  resumePlayback: boolean;
  preventSleepDuringPlayback: boolean;
  eqEnabledByDefault: boolean;
  defaultEqPreset: string;
  extractArtwork: boolean;
  visualizerMode: VisualizerMode;
}

export type SortBy = "title" | "artist" | "album" | "duration" | "date_added" | "track_number";
export type SortDir = "asc" | "desc";

export interface SongQuery {
  search?: string;
  sortBy?: SortBy;
  sortDir?: SortDir;
  folderId?: number;
  relativeDir?: string;
  includeSubfolders?: boolean;
  artistId?: number;
  albumId?: number;
  statusFilter?: "all" | "ok" | "issues";
}

export interface LibraryStats {
  totalSongs: number;
  playableSongs: number;
  issueSongs: number;
  totalArtists: number;
  totalAlbums: number;
  totalFolders: number;
  totalPlaylists: number;
  totalDurationMs: number;
  totalSizeBytes: number;
}

export interface ScanProgress {
  folderId: number;
  folderName: string;
  phase: "discovering" | "scanning" | "finalizing" | "complete";
  processed: number;
  total: number;
  added: number;
  updated: number;
  skipped: number;
  missing: number;
  issues: number;
  currentFile: string;
}

export interface ArtworkCacheStats {
  fileCount: number;
  totalBytes: number;
}

export interface PlaybackHistoryEntry {
  id: number;
  playedAt: number;
  song: Song;
}

export interface SleepTimerState {
  mode: "off" | "minutes" | "songs";
  active: boolean;
  remainingSecs: number;
  remainingSongs: number;
  targetValue: number;
  triggered: boolean;
  triggeredReason: string | null;
}
