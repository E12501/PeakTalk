import { useSyncExternalStore } from "react";
import { Lorax, type Profile, activeProfileOf, isHeating, secondsRemaining } from "../rigkit";
import { customProfiles } from "../app/customProfiles";
import { store } from "../app/store";
import {
  type RemoteCommand,
  type RemoteProfile,
  type RemoteReply,
  commandTopic,
  makeCode,
  publishTopic,
  replyTopic,
  signReply,
  subscribeTopic,
  verifyCommand,
} from "./remoteLink";

const HOST_CODE_KEY = "peaktalk.remote.hostCode";
const HOST_BASE_URL_KEY = "peaktalk.remote.webBaseUrl";

export interface RemoteHostSnapshot {
  code: string;
  listening: boolean;
  streamOpen: boolean;
  log: string[];
  expiresAt: number | null;
  webBaseUrl: string;
}

function loadHostCode(): string {
  try {
    const saved = localStorage.getItem(HOST_CODE_KEY);
    if (saved) return saved;
    const fresh = makeCode();
    localStorage.setItem(HOST_CODE_KEY, fresh);
    return fresh;
  } catch {
    return makeCode();
  }
}

function loadBaseUrl(): string {
  try {
    const saved = localStorage.getItem(HOST_BASE_URL_KEY);
    if (saved) return saved;
  } catch { /* ignore */ }
  return typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "https://peaktalk.app/";
}

class RemoteHostStore {
  private snap: RemoteHostSnapshot;
  private listeners = new Set<() => void>();
  private unsubscribeStream: (() => void) | null = null;
  private autoOffTimer: ReturnType<typeof setTimeout> | null = null;
  private seen = new Set<string>();
  private lastStart = 0;
  private queue: RemoteCommand[] = [];
  private processing = false;

  constructor() {
    this.snap = {
      code: loadHostCode(),
      listening: false,
      streamOpen: false,
      log: [],
      expiresAt: null,
      webBaseUrl: loadBaseUrl(),
    };
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.snap;

  private set(patch: Partial<RemoteHostSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  setWebBaseUrl(url: string) {
    this.set({ webBaseUrl: url });
    try {
      if (url.trim()) localStorage.setItem(HOST_BASE_URL_KEY, url.trim());
      else localStorage.removeItem(HOST_BASE_URL_KEY);
    } catch { /* ignore */ }
  }

  start() {
    if (this.snap.listening) return;
    const expiresAt = Date.now() + 2 * 60 * 60 * 1000;
    this.set({ listening: true, expiresAt });
    this.note("Remote control is on");
    void this.openStream();
    this.autoOffTimer = setTimeout(() => {
      this.stop("Turned itself off after 2 hours");
    }, 2 * 60 * 60 * 1000);
  }

  stop(reason = "Remote control is off") {
    if (!this.snap.listening) return;
    this.unsubscribeStream?.();
    this.unsubscribeStream = null;
    if (this.autoOffTimer) clearTimeout(this.autoOffTimer);
    this.autoOffTimer = null;
    this.set({ listening: false, expiresAt: null, streamOpen: false });
    this.note(reason);
  }

  newCode() {
    const fresh = makeCode();
    try { localStorage.setItem(HOST_CODE_KEY, fresh); } catch { /* ignore */ }
    this.seen.clear();
    this.set({ code: fresh });
    this.note("Made a new pairing code");
    if (this.snap.listening) void this.openStream();
  }

  private async openStream() {
    this.unsubscribeStream?.();
    this.unsubscribeStream = null;
    const code = this.snap.code;
    const topic = await commandTopic(code);
    if (!this.snap.listening || this.snap.code !== code) return;

    this.unsubscribeStream = subscribeTopic(topic, {
      onState: (open) => this.set({ streamOpen: open }),
      onMessage: (text) => void this.receive(text),
    });
  }

  private async receive(raw: string) {
    let cmd: RemoteCommand;
    try {
      cmd = JSON.parse(raw) as RemoteCommand;
    } catch {
      return;
    }
    if (!(await verifyCommand(this.snap.code, cmd))) {
      this.note("Ignored a command with a bad signature");
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - cmd.t) > 30) {
      this.note("Ignored an old command");
      return;
    }
    if (this.seen.has(cmd.n)) return;
    this.seen.add(cmd.n);
    if (this.seen.size > 200) this.seen.clear();

    this.queue.push(cmd);
    void this.drainQueue();
  }

  private async drainQueue() {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const cmd = this.queue.shift()!;
        await this.runCommand(cmd);
      }
    } finally {
      this.processing = false;
    }
  }

  private async runCommand(request: RemoteCommand) {
    const cmd = request.c;
    let ok = true;
    let message = "";

    try {
      if (cmd.startsWith("start:")) {
        if (Date.now() - this.lastStart <= 5000) throw new Error("Please wait a few seconds between starts.");
        this.lastStart = Date.now();
        const profileId = cmd.slice("start:".length);
        this.note(`Remote start: ${profileId}`);
        message = await store.startRemoteProfile(profileId);
      } else if (cmd.startsWith("startTemp:")) {
        if (Date.now() - this.lastStart <= 5000) throw new Error("Please wait a few seconds between starts.");
        this.lastStart = Date.now();
        const [rawF, rawS] = cmd.slice("startTemp:".length).split(":");
        const f = Number(rawF) || 500;
        const s = Number(rawS) || 45;
        this.note(`Remote start: ${Math.round(f)}°F for ${Math.round(s)}s`);
        message = await store.startRemoteTemp(f, s);
      } else if (cmd === "start0" || cmd === "start1" || cmd === "start2" || cmd === "start3") {
        if (Date.now() - this.lastStart <= 5000) throw new Error("Please wait a few seconds between starts.");
        this.lastStart = Date.now();
        const slot = Number(cmd.slice(5));
        this.note(`Remote start: slot ${slot + 1}`);
        message = await store.startRemoteProfile(`device:${slot}`);
      } else if (cmd === "boost") {
        this.note("Remote boost");
        await store.boost();
        message = "Boosting.";
      } else if (cmd === "stop") {
        this.note("Remote stop");
        await store.stopSession();
        message = "Stopped.";
      } else if (cmd === "stealth:on" || cmd === "stealth:off") {
        const on = cmd === "stealth:on";
        const dev = store.getSnapshot().peakPro?.device;
        if (!dev) throw new Error("The Peak Pro is not connected and ready.");
        await dev.setStealthMode(on);
        this.note(`Remote stealth ${on ? "on" : "off"}`);
        message = `Stealth mode is ${on ? "on" : "off"}.`;
      } else if (cmd === "lantern:on" || cmd === "lantern:off") {
        const on = cmd === "lantern:on";
        const dev = store.getSnapshot().peakPro?.device;
        if (!dev) throw new Error("The Peak Pro is not connected and ready.");
        await dev.setLantern(on);
        this.note(`Remote lantern ${on ? "on" : "off"}`);
        message = `Lantern is ${on ? "on" : "off"}.`;
      } else if (cmd === "status") {
        message = "Ready.";
      } else {
        ok = false;
        message = "Unknown command.";
      }
    } catch (e) {
      ok = false;
      message = e instanceof Error ? e.message : "Command failed.";
      this.note(`Failed: ${message}`);
    }

    await this.sendReply(request, ok, message);
  }

  private async sendReply(request: RemoteCommand, ok: boolean, msg: string) {
    const snap = store.getSnapshot();
    const s = snap.peakPro?.state;
    const active = s ? activeProfileOf(s) : undefined;
    const baseProfiles: Profile[] = store.visibleProfiles().length
      ? store.visibleProfiles()
      : [
          { slot: 0, name: "High Flavor" },
          { slot: 1, name: "Balanced Flavor" },
          { slot: 2, name: "Strong Vapor" },
          { slot: 3, name: "Most Vapor" },
        ];
    const deviceProfiles: RemoteProfile[] = baseProfiles.map((p) => ({
      id: `device:${p.slot}`,
      name: p.name || `Profile ${p.slot + 1}`,
      fahrenheit: p.fahrenheit !== undefined ? Math.round(p.fahrenheit) : null,
      seconds: p.seconds !== undefined ? Math.round(p.seconds) : null,
      isCustom: false,
    }));

    const customList: RemoteProfile[] = customProfiles.getSnapshot().map((c) => ({
      id: `custom:${c.id}`,
      name: c.name,
      fahrenheit: Math.round(c.fahrenheit),
      seconds: Math.round(c.seconds),
      isCustom: true,
    }));

    const reply: RemoteReply = {
      cmd: request.c,
      n: request.n,
      ok,
      msg,
      battery: s?.batteryPercent ?? null,
      bowl: s?.temperatureFahrenheit !== undefined ? Math.round(s.temperatureFahrenheit) : null,
      heating: s ? isHeating(s) : false,
      state: s ? Lorax.operatingStateName(s.operatingState) : "Not connected",
      rigConnected: Boolean(s?.connected),
      activeProfile: snap.activeCustom?.name ?? active?.name ?? null,
      target: s?.commandedFahrenheit !== undefined
        ? Math.round(s.commandedFahrenheit)
        : active?.fahrenheit !== undefined
          ? Math.round(active.fahrenheit)
          : null,
      remaining: s && secondsRemaining(s) !== undefined ? Math.round(secondsRemaining(s)!) : null,
      profiles: [...deviceProfiles, ...customList],
      t: Math.floor(Date.now() / 1000),
      s: "",
    };

    reply.s = await signReply(this.snap.code, reply);
    try {
      const topic = await replyTopic(this.snap.code);
      await publishTopic(topic, JSON.stringify(reply));
    } catch { /* ignore */ }
  }

  private note(text: string) {
    const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    this.set({ log: [`${time}  ${text}`, ...this.snap.log].slice(0, 30) });
  }
}

export const remoteHost = new RemoteHostStore();
export const useRemoteHost = () => useSyncExternalStore(remoteHost.subscribe, remoteHost.getSnapshot);
