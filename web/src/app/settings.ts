import { useSyncExternalStore } from "react";

export type Units = "F" | "C";

export interface Settings {
  units: Units;
  heatColorsNumber: boolean;
  ambientGlow: boolean;
}

const KEY = "peaktalk.settings.v1";
const defaults: Settings = {
  units: "F",
  heatColorsNumber: true,
  ambientGlow: true,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

class SettingsStore {
  private value = load();
  private listeners = new Set<() => void>();
  private rigColors: { a: string; b: string; c: string } | null = null;

  constructor() {
    this.apply();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.value;

  update(patch: Partial<Settings>) {
    this.value = { ...this.value, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(this.value)); } catch { /* ignore */ }
    this.apply();
    for (const l of this.listeners) l();
  }

  setRigColors(colors: { a: string; b: string; c: string } | null) {
    this.rigColors = colors;
    this.apply();
  }

  private apply() {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const c = this.rigColors ?? { a: "#8b5cf6", b: "#1d2f4a", c: "#2a1d4a" };
    root.style.setProperty("--wp-a", c.a);
    root.style.setProperty("--wp-b", c.b);
    root.style.setProperty("--wp-c", c.c);
    root.style.setProperty("--glow", this.value.ambientGlow ? "0.28" : "0");
  }
}

export const settings = new SettingsStore();
export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.getSnapshot);

export const formatTemp = (f: number | undefined, units: Units, digits = 0) => {
  if (f === undefined) return "—";
  const v = units === "F" ? f : ((f - 32) * 5) / 9;
  return v.toFixed(digits);
};
