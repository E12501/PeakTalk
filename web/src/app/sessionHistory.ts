import { useSyncExternalStore } from "react";

export interface TempSample {
  t: number; // epoch ms
  f: number;
}

export interface SessionRecord {
  id: string;
  deviceName: string;
  profileName?: string;
  startedAt: number;
  endedAt: number;
  targetFahrenheit?: number;
  plannedSeconds?: number;
  samples: TempSample[];
  adjustmentCount: number;
  startingBatteryPercent?: number;
  endingBatteryPercent?: number;
}

const STORAGE_KEY = "peaktalk.sessionHistory.v1";
const MAX_SAVED_SESSIONS = 250;

export function sessionDurationSeconds(s: SessionRecord): number {
  return Math.max(0, (s.endedAt - s.startedAt) / 1000);
}

export function sessionPeakF(s: SessionRecord): number | undefined {
  if (!s.samples.length) return undefined;
  let max = -Infinity;
  for (const sample of s.samples) if (sample.f > max) max = sample.f;
  return max;
}

export function sessionAverageF(s: SessionRecord): number | undefined {
  if (!s.samples.length) return undefined;
  let sum = 0;
  for (const sample of s.samples) sum += sample.f;
  return sum / s.samples.length;
}

export function sessionBatteryUsed(s: SessionRecord): number | undefined {
  if (s.startingBatteryPercent === undefined || s.endingBatteryPercent === undefined) return undefined;
  return Math.max(0, s.startingBatteryPercent - s.endingBatteryPercent);
}

export const SessionCoach = {
  liveInsight(opts: {
    currentFahrenheit?: number;
    targetFahrenheit?: number;
    adjustmentCount: number;
    isCoolingDown: boolean;
  }): string {
    if (opts.isCoolingDown) {
      return "Cooling down. Let the device return to a safe temperature.";
    }
    if (opts.currentFahrenheit === undefined || opts.targetFahrenheit === undefined) {
      return "Watching your temperature and session behavior.";
    }
    if (opts.currentFahrenheit > opts.targetFahrenheit + 20) {
      return "Running hot. Consider a lower temperature next time.";
    }
    if (opts.adjustmentCount >= 2) {
      return "Multiple adjustments detected. A different starting profile may feel smoother.";
    }
    if (opts.currentFahrenheit < opts.targetFahrenheit - 10) {
      return "Heating toward your target.";
    }
    return "At target. Your temperature is looking steady.";
  },

  completedInsight(s: SessionRecord): string {
    const adjustments = s.adjustmentCount ?? 0;
    if (adjustments >= 2) {
      return `You used Boost ${adjustments} times. Try a slightly stronger starting profile.`;
    }
    if (s.targetFahrenheit !== undefined) {
      const holding = s.samples.filter((sample) => sample.f >= s.targetFahrenheit! - 10);
      if (holding.length > 0) {
        const avg = holding.reduce((sum, x) => sum + x.f, 0) / holding.length;
        if (avg >= s.targetFahrenheit + 15) {
          return "This session ran hot. Try 5°C (10°F) lower for smoother flavor.";
        }
      }
    }
    const dur = sessionDurationSeconds(s);
    if (s.plannedSeconds !== undefined && dur > s.plannedSeconds + 10) {
      return "This session ran longer than planned. Try shortening it by about 10 seconds.";
    }
    if (s.plannedSeconds !== undefined && dur < s.plannedSeconds * 0.75) {
      return "You stopped early. Try the full planned time if you want a more complete session.";
    }
    return "Your temperature stayed close to the target. Nice, consistent session.";
  },
};

function loadSessions(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SessionRecord[];
    return Array.isArray(list) ? list.sort((a, b) => b.startedAt - a.startedAt) : [];
  } catch {
    return [];
  }
}

function persistSessions(list: SessionRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
}

class SessionHistoryStore {
  private sessions = loadSessions();
  private active = new Map<string, SessionRecord>();
  private listeners = new Set<() => void>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.sessions;

  private emit() {
    persistSessions(this.sessions);
    for (const l of this.listeners) l();
  }

  begin(opts: {
    deviceName: string;
    profileName?: string;
    targetFahrenheit?: number;
    plannedSeconds?: number;
    batteryPercent?: number;
  }): string {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.active.set(id, {
      id,
      deviceName: opts.deviceName,
      profileName: opts.profileName?.trim() || undefined,
      startedAt: now,
      endedAt: now,
      targetFahrenheit: opts.targetFahrenheit,
      plannedSeconds: opts.plannedSeconds,
      samples: [],
      adjustmentCount: 0,
      startingBatteryPercent: opts.batteryPercent,
      endingBatteryPercent: opts.batteryPercent,
    });
    return id;
  }

  append(sample: TempSample, id?: string) {
    if (!id) return;
    const s = this.active.get(id);
    if (!s) return;
    s.samples.push(sample);
    s.endedAt = sample.t;
  }

  recordAdjustment(id?: string) {
    if (!id) return;
    const s = this.active.get(id);
    if (!s) return;
    s.adjustmentCount += 1;
  }

  finish(id?: string, batteryPercent?: number) {
    if (!id) return;
    const s = this.active.get(id);
    this.active.delete(id);
    if (!s) return;
    s.endedAt = Math.max(s.endedAt, Date.now());
    if (batteryPercent !== undefined) s.endingBatteryPercent = batteryPercent;

    const dur = sessionDurationSeconds(s);
    if (dur < 1 && s.samples.length === 0) return;
    const peak = sessionPeakF(s);
    if (s.targetFahrenheit === undefined || peak === undefined || peak < s.targetFahrenheit) return;

    this.sessions = [s, ...this.sessions].slice(0, MAX_SAVED_SESSIONS);
    this.emit();
  }

  delete(id: string) {
    this.sessions = this.sessions.filter((x) => x.id !== id);
    this.emit();
  }

  clear() {
    this.sessions = [];
    this.emit();
  }
}

export const sessionHistory = new SessionHistoryStore();
export const useSessionHistory = () => useSyncExternalStore(sessionHistory.subscribe, sessionHistory.getSnapshot);
