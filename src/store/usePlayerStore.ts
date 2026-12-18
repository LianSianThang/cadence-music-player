import { create } from "zustand";
import type {
  PlaybackHistoryEntry,
  PlaybackStateSnapshot,
  RepeatMode,
  SleepTimerState,
  Song,
  VisualizerFrame,
} from "../types";
import { api } from "../lib/tauri";

interface PlayerState {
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
  visualizer: VisualizerFrame;
  history: PlaybackHistoryEntry[];
  sleepTimer: SleepTimerState;

  applySnapshot: (snap: PlaybackStateSnapshot) => void;
  setPosition: (positionMs: number, durationMs: number) => void;
  setVisualizer: (frame: VisualizerFrame) => void;
  setSleepTimerState: (st: SleepTimerState) => void;
  loadPlaybackState: () => Promise<void>;
  loadSleepTimer: () => Promise<void>;
  setSleepTimerMinutes: (minutes: number) => Promise<void>;
  setSleepTimerSongs: (songs: number) => Promise<void>;
  cancelSleepTimer: () => Promise<void>;
  dismissSleepTimerTriggered: () => Promise<void>;
  refreshHistory: () => Promise<void>;

  playSong: (songId: number) => Promise<void>;
  playSongs: (songs: Song[], startIndex?: number) => Promise<void>;
  jumpToQueuePos: (orderPos: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  cycleRepeat: () => Promise<void>;
  addToQueue: (songIds: number[]) => Promise<void>;
  playNextInQueue: (songIds: number[]) => Promise<void>;
  removeFromQueue: (queueIndex: number) => Promise<void>;
}

const EMPTY_VIS: VisualizerFrame = {
  bars: new Array(64).fill(0),
  waveform: new Array(128).fill(0),
  peakL: 0,
  peakR: 0,
};

const EMPTY_SLEEP_TIMER: SleepTimerState = {
  mode: "off",
  active: false,
  remainingSecs: 0,
  remainingSongs: 0,
  targetValue: 0,
  triggered: false,
  triggeredReason: null,
};

export const usePlayerStore = create<PlayerState>((set, get) => ({
  status: "stopped",
  currentSong: null,
  positionMs: 0,
  durationMs: 0,
  volume: 0.75,
  muted: false,
  shuffle: false,
  repeatMode: "off",
  queue: [],
  queueIndex: null,
  playOrder: [],
  orderPos: null,
  outputDevice: null,
  gapless: true,
  visualizer: EMPTY_VIS,
  history: [],
  sleepTimer: EMPTY_SLEEP_TIMER,

  applySnapshot: (snap) => {
    set({
      status: snap.status,
      currentSong: snap.currentSong,
      positionMs: snap.positionMs,
      durationMs: snap.durationMs,
      volume: snap.volume,
      muted: snap.muted,
      shuffle: snap.shuffle,
      repeatMode: snap.repeatMode,
      queue: snap.queue,
      queueIndex: snap.queueIndex,
      playOrder: snap.playOrder ?? [],
      orderPos: snap.orderPos ?? null,
      outputDevice: snap.outputDevice,
      gapless: snap.gapless,
    });
  },

  setPosition: (positionMs, durationMs) => {
    set((s) => ({
      positionMs,
      durationMs: durationMs > 0 ? durationMs : s.durationMs,
    }));
  },

  setVisualizer: (visualizer) => set({ visualizer }),
  setSleepTimerState: (sleepTimer) => set({ sleepTimer }),

  loadPlaybackState: async () => {
    try {
      const snap = await api.getPlaybackState();
      get().applySnapshot(snap);
    } catch {
      // ignore
    }
  },

  loadSleepTimer: async () => {
    try {
      const sleepTimer = await api.getSleepTimer();
      set({ sleepTimer });
    } catch {
      // ignore
    }
  },

  setSleepTimerMinutes: async (minutes) => {
    const sleepTimer = await api.setSleepTimerMinutes(minutes);
    set({ sleepTimer });
  },

  setSleepTimerSongs: async (songs) => {
    const sleepTimer = await api.setSleepTimerSongs(songs);
    set({ sleepTimer });
  },

  cancelSleepTimer: async () => {
    const sleepTimer = await api.cancelSleepTimer();
    set({ sleepTimer });
  },

  dismissSleepTimerTriggered: async () => {
    const sleepTimer = await api.dismissSleepTimerTriggered();
    set({ sleepTimer });
  },

  refreshHistory: async () => {
    try {
      const history = await api.getPlaybackHistory(40);
      set({ history });
    } catch {
      // ignore
    }
  },

  playSong: async (songId) => {
    await api.playSong(songId);
  },

  playSongs: async (songs, startIndex = 0) => {
    const playable = songs.filter((s) => s.status === "ok");
    if (playable.length === 0) return;
    const targetSong = songs[startIndex];
    let adjustedIdx = 0;
    if (targetSong && targetSong.status === "ok") {
      const found = playable.findIndex((s) => s.id === targetSong.id);
      adjustedIdx = found >= 0 ? found : 0;
    }
    await api.playQueue(
      playable.map((s) => s.id),
      adjustedIdx,
    );
  },

  jumpToQueuePos: async (orderPos) => {
    await api.jumpToQueuePos(orderPos);
  },

  togglePlayPause: async () => {
    await api.togglePlayPause();
  },

  next: async () => {
    await api.nextTrack();
  },

  previous: async () => {
    await api.previousTrack();
  },

  seek: async (positionMs) => {
    set({ positionMs });
    await api.seekTo(Math.max(0, Math.round(positionMs)));
  },

  setVolume: async (volume) => {
    const clamped = Math.max(0, Math.min(1, volume));
    set({ volume: clamped });
    await api.setVolume(clamped);
  },

  toggleMute: async () => {
    const nextMuted = !get().muted;
    set({ muted: nextMuted });
    await api.setMuted(nextMuted);
  },

  toggleShuffle: async () => {
    const nextShuffle = !get().shuffle;
    set({ shuffle: nextShuffle });
    await api.setShuffle(nextShuffle);
  },

  cycleRepeat: async () => {
    const cur = get().repeatMode;
    const next: RepeatMode = cur === "off" ? "all" : cur === "all" ? "one" : "off";
    set({ repeatMode: next });
    await api.setRepeatMode(next);
  },

  addToQueue: async (songIds) => {
    await api.addToQueue(songIds);
  },

  playNextInQueue: async (songIds) => {
    await api.playNextInQueue(songIds);
  },

  removeFromQueue: async (queueIndex) => {
    await api.removeFromQueue(queueIndex);
  },
}));
