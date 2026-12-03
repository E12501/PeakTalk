import { useSyncExternalStore } from "react";

export const MAX_SAFE_FAHRENHEIT = 630;
const STORAGE_KEY = "peaktalk.customProfiles.v1";

export interface CustomProfile {
  id: string;
  name: string;
  fahrenheit: number;
  seconds: number;
}

export function clampProfile(p: CustomProfile): CustomProfile {
  return {
    ...p,
    fahrenheit: Math.min(Math.max(p.fahrenheit, 350), MAX_SAFE_FAHRENHEIT),
    seconds: Math.min(Math.max(p.seconds, 10), 180),
  };
}

function encodeBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(encoded: string): string | null {
  try {
    let b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    b64 += "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function profileSharePayload(p: CustomProfile): string {
  const safe = clampProfile(p);
  return encodeBase64Url(JSON.stringify({ id: safe.id, name: safe.name, fahrenheit: safe.fahrenheit, seconds: safe.seconds }));
}

export function profileShareUrl(p: CustomProfile): string {
  const encoded = profileSharePayload(p);
  const base = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "https://peaktalk.app/";
  const u = new URL(base);
  u.searchParams.set("profile", encoded);
  return u.toString();
}

export function profileAppUrl(p: CustomProfile): string {
  return `peaktalk://profile?data=${encodeURIComponent(profileSharePayload(p))}`;
}

export function parseProfileShare(input: string): CustomProfile | null {
  let encoded = input.trim();
  if (!encoded) return null;
  if (encoded.includes("://") || encoded.startsWith("peaktalk:")) {
    try {
      const u = new URL(encoded);
      encoded = u.searchParams.get("profile") ?? u.searchParams.get("data") ?? "";
    } catch {
      return null;
    }
  }
  if (!encoded) return null;
  const raw = decodeBase64Url(encoded);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CustomProfile>;
    const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
    if (!name || typeof parsed.fahrenheit !== "number" || !Number.isFinite(parsed.fahrenheit)) return null;
    if (typeof parsed.seconds !== "number" || !Number.isFinite(parsed.seconds)) return null;
    return clampProfile({
      id: typeof parsed.id === "string" && parsed.id ? parsed.id : crypto.randomUUID(),
      name,
      fahrenheit: parsed.fahrenheit,
      seconds: parsed.seconds,
    });
  } catch {
    return null;
  }
}

function loadProfiles(): CustomProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as CustomProfile[];
    if (!Array.isArray(list)) return [];
    return list.map(clampProfile);
  } catch {
    return [];
  }
}

function persistProfiles(list: CustomProfile[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
}

class CustomProfileStore {
  private list = loadProfiles();
  private listeners = new Set<() => void>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.list;

  private emit() {
    persistProfiles(this.list);
    for (const l of this.listeners) l();
  }

  save(p: CustomProfile) {
    const safe = clampProfile(p);
    const idx = this.list.findIndex((x) => x.id === safe.id);
    this.list = idx >= 0 ? this.list.map((x, i) => (i === idx ? safe : x)) : [...this.list, safe];
    this.emit();
  }

  delete(id: string) {
    this.list = this.list.filter((x) => x.id !== id);
    this.emit();
  }

  importShared(input: string): CustomProfile | null {
    const parsed = parseProfileShare(input);
    if (!parsed) return null;
    const unique = this.uniqueName(parsed.name);
    const created: CustomProfile = { ...parsed, id: crypto.randomUUID(), name: unique };
    this.save(created);
    return created;
  }

  private uniqueName(proposed: string): string {
    const exists = (n: string) => this.list.some((p) => p.name.toLowerCase() === n.toLowerCase());
    if (!exists(proposed)) return proposed;
    let num = 2;
    while (exists(`${proposed} ${num}`)) num++;
    return `${proposed} ${num}`;
  }
}

export const customProfiles = new CustomProfileStore();
export const useCustomProfiles = () => useSyncExternalStore(customProfiles.subscribe, customProfiles.getSnapshot);
