import { create } from "zustand";
import type { EqMode, EqPreset, EqSettings } from "../types";
import { api } from "../lib/tauri";

interface EqState {
  settings: EqSettings;
  responseCurve: number[];
  presets: EqPreset[];
  loaded: boolean;

  loadEq: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setMode: (mode: EqMode) => Promise<void>;
  setPreamp: (preampDb: number) => Promise<void>;
  setBand: (index: number, gainDb: number) => Promise<void>;
  reset: () => Promise<void>;
  applyPreset: (name: string) => Promise<void>;
  saveCustomPreset: (name: string) => Promise<EqPreset>;
  renameCustomPreset: (id: number, name: string) => Promise<void>;
  deleteCustomPreset: (id: number) => Promise<void>;
}

const DEFAULT_EQ: EqSettings = {
  enabled: true,
  mode: "10band",
  preampDb: 0,
  bandsDb: new Array(10).fill(0),
  activePreset: "Flat",
};

export const useEqStore = create<EqState>((set, get) => ({
  settings: DEFAULT_EQ,
  responseCurve: new Array(96).fill(0),
  presets: [],
  loaded: false,

  loadEq: async () => {
    try {
      const [payload, presets] = await Promise.all([api.getEqState(), api.getEqPresets()]);
      set({
        settings: payload.settings,
        responseCurve: payload.responseCurve,
        presets,
        loaded: true,
      });
    } catch {
      set({ loaded: true });
    }
  },

  setEnabled: async (enabled) => {
    const payload = await api.setEqEnabled(enabled);
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  setMode: async (mode) => {
    const payload = await api.setEqMode(mode);
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  setPreamp: async (preampDb) => {
    set((s) => ({
      settings: { ...s.settings, preampDb, activePreset: "Custom" },
    }));
    const payload = await api.setEqPreamp(preampDb);
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  setBand: async (index, gainDb) => {
    set((s) => {
      const next = [...s.settings.bandsDb];
      next[index] = gainDb;
      return { settings: { ...s.settings, bandsDb: next, activePreset: "Custom" } };
    });
    const payload = await api.setEqBand(index, gainDb);
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  reset: async () => {
    const payload = await api.resetEq();
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  applyPreset: async (name) => {
    const payload = await api.applyEqPreset(name);
    set({ settings: payload.settings, responseCurve: payload.responseCurve });
  },

  saveCustomPreset: async (name) => {
    const saved = await api.saveCustomEqPreset(name);
    const presets = await api.getEqPresets();
    set((s) => ({
      presets,
      settings: { ...s.settings, activePreset: saved.name },
    }));
    return saved;
  },

  renameCustomPreset: async (id, name) => {
    await api.renameCustomEqPreset(id, name);
    const presets = await api.getEqPresets();
    set({ presets });
    await get().loadEq();
  },

  deleteCustomPreset: async (id) => {
    await api.deleteCustomEqPreset(id);
    const presets = await api.getEqPresets();
    set({ presets });
  },
}));
