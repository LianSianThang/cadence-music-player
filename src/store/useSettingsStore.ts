import { create } from "zustand";
import type { AppSettings, OutputDeviceInfo } from "../types";
import { api } from "../lib/tauri";

const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  startupView: "home",
  scanOnStartup: true,
  minimizeToTray: true,
  defaultVolume: 0.75,
  outputDevice: null,
  gaplessPlayback: true,
  resumePlayback: true,
  preventSleepDuringPlayback: true,
  eqEnabledByDefault: true,
  defaultEqPreset: "Flat",
  extractArtwork: true,
  visualizerMode: "bars",
};

interface SettingsState {
  settings: AppSettings;
  outputDevices: OutputDeviceInfo[];
  loaded: boolean;
  loadSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshOutputDevices: () => Promise<void>;
  setOutputDevice: (deviceName: string | null) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  outputDevices: [],
  loaded: false,

  loadSettings: async () => {
    try {
      const [settings, outputDevices] = await Promise.all([
        api.getSettings(),
        api.getOutputDevices(),
      ]);
      // Migrate removed visualizer mode values (e.g. legacy "lyrics") back to a valid mode
      if (!["off", "bars", "analyzer", "waveform"].includes(settings.visualizerMode)) {
        settings.visualizerMode = "bars";
      }
      document.documentElement.setAttribute("data-theme", settings.theme);
      set({ settings, outputDevices, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  updateSettings: async (patch) => {
    const merged: AppSettings = { ...get().settings, ...patch };
    document.documentElement.setAttribute("data-theme", merged.theme);
    set({ settings: merged });
    try {
      const saved = await api.updateSettings(merged);
      set({ settings: saved });
    } catch {
      // keep optimistic
    }
  },

  refreshOutputDevices: async () => {
    try {
      const outputDevices = await api.getOutputDevices();
      set({ outputDevices });
    } catch {
      // ignore
    }
  },

  setOutputDevice: async (deviceName) => {
    await api.setOutputDevice(deviceName);
    set((s) => ({ settings: { ...s.settings, outputDevice: deviceName } }));
  },
}));
