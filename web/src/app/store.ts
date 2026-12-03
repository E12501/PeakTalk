import { useSyncExternalStore } from "react";
import {
  Lorax,
  PeakProDevice,
  PeakProSimulator,
  type PeakProState,
  type Profile,
  activeProfileOf,
  isHeating,
  sleep,
} from "../rigkit";
import { WebBluetoothTransport } from "../ble/webBluetoothTransport";
import { type CustomProfile, customProfiles } from "./customProfiles";
import { type TempSample, sessionHistory } from "./sessionHistory";
import { settings } from "./settings";

export const CUSTOM_SCRATCH_SLOT = 3;
const REMEMBERED_KEY = "peaktalk.rememberedPeakPro";
const MAX_LIVE_SAMPLES = 900;

export interface PeakProSlot {
  device: PeakProDevice;
  state: PeakProState;
  history: TempSample[];
  deviceName: string;
  sessionBoostCount: number;
  error?: string;
}

export interface StoreSnapshot {
  bluetoothAvailable: boolean;
  mock: boolean;
  connecting: boolean;
  error?: string;
  peakPro?: PeakProSlot;
  selectedCustom?: CustomProfile;
  activeCustom?: CustomProfile;
}

interface CustomScratchSnapshot {
  profile?: Profile;
  activeSlot: number;
}

class PeakTalkStore {
  private snap: StoreSnapshot;
  private listeners = new Set<() => void>();
  private simulator?: PeakProSimulator;
  private wasHeating = false;
  private historySessionId?: string;
  private customScratchSnapshot: CustomScratchSnapshot | null = null;
  private preparedCustomId?: string;
  private lastDevice?: BluetoothDevice;

  constructor() {
    const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
    const bluetoothAvailable = typeof navigator !== "undefined" && "bluetooth" in navigator;
    const mock = params.has("mock") || params.has("demo");
    this.snap = { bluetoothAvailable, mock, connecting: false };
    if (mock) void this.startMock(params.has("demo"));
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.snap;

  private set(patch: Partial<StoreSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  // ---- Mock / Simulator -----------------------------------------------------

  async startMock(demo = false) {
    if (this.snap.mock && this.snap.peakPro) return;
    if (this.snap.peakPro) await this.disconnect();
    this.set({ mock: true, error: undefined });
    const sim = new PeakProSimulator();
    this.simulator = sim;
    const dev = new PeakProDevice(sim.transport);
    this.attachPeakPro(dev, "Peak Pro");
    await dev.connect();
    dev.startPolling();
    if (demo) {
      setTimeout(() => {
        void this.run("Start", () => dev.startSession());
      }, 900);
    }
  }

  async stopMock() {
    if (!this.snap.mock) return;
    await this.disconnect();
    this.simulator?.stop();
    this.simulator = undefined;
    this.set({ mock: false });
  }

  // ---- Real Bluetooth -------------------------------------------------------

  async connect(filtered = false) {
    if (this.snap.connecting) return;
    this.set({ connecting: true, error: undefined });
    try {
      const options: RequestDeviceOptions = filtered
        ? {
            filters: [
              { services: [Lorax.UUIDs.legacyService] },
              { services: [Lorax.UUIDs.service] },
              { services: [Lorax.UUIDs.pupService] },
              { namePrefix: "Peak" },
              { namePrefix: "peak" },
              { namePrefix: "Puffco" },
              { namePrefix: "puffco" },
            ],
            optionalServices: Lorax.optionalServices,
          }
        : {
            // Match BluetoothManager.swift (`scanForPeripherals(withServices: nil)`):
            // some Peak Pro firmware/custom names omit Lorax UUIDs in the initial scan packet.
            acceptAllDevices: true,
            optionalServices: Lorax.optionalServices,
          };
      const device = await navigator.bluetooth.requestDevice(options);
      await this.connectDevice(device);
      this.remember(device.id);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotFoundError")) {
        this.set({ error: describeError(e) });
      }
    } finally {
      this.set({ connecting: false });
    }
  }

  async refreshConnection() {
    if (this.snap.mock) return;
    if (this.lastDevice) {
      this.set({ connecting: true, error: undefined });
      try {
        await this.snap.peakPro?.device.disconnect();
        await this.connectDevice(this.lastDevice);
      } catch (e) {
        this.set({ error: describeError(e) });
      } finally {
        this.set({ connecting: false });
      }
      return;
    }
    await this.reconnectRemembered();
  }

  private async connectDevice(device: BluetoothDevice) {
    this.lastDevice = device;
    const transport = new WebBluetoothTransport(device);
    const name = device.name ?? "Peak Pro";
    await transport.open(Lorax.optionalServices);
    const dev = new PeakProDevice(transport);
    this.attachPeakPro(dev, name);
    await dev.connect();
    dev.startPolling();
  }

  async reconnectRemembered() {
    if (this.snap.mock || !this.snap.bluetoothAvailable || !("getDevices" in navigator.bluetooth)) return;
    const id = this.remembered();
    if (!id || this.snap.peakPro) return;
    let devices: BluetoothDevice[];
    try {
      devices = await navigator.bluetooth.getDevices();
    } catch {
      return;
    }
    const device = devices.find((d) => d.id === id);
    if (!device) return;
    this.set({ connecting: true });
    try {
      await this.connectDevice(device);
    } catch { /* not in range */ }
    this.set({ connecting: false });
  }

  async disconnect() {
    const slot = this.snap.peakPro;
    if (slot) await slot.device.disconnect();
    this.wasHeating = false;
    this.historySessionId = undefined;
    this.customScratchSnapshot = null;
    this.preparedCustomId = undefined;
    this.set({ peakPro: undefined, selectedCustom: undefined, activeCustom: undefined });
    if (!this.snap.mock) {
      try { localStorage.removeItem(REMEMBERED_KEY); } catch { /* ignore */ }
    }
  }

  private remembered(): string | null {
    try { return localStorage.getItem(REMEMBERED_KEY); } catch { return null; }
  }

  private remember(id: string) {
    try { localStorage.setItem(REMEMBERED_KEY, id); } catch { /* ignore */ }
  }

  // ---- Device State Sync ----------------------------------------------------

  private attachPeakPro(device: PeakProDevice, deviceName: string) {
    this.wasHeating = false;
    this.set({
      peakPro: {
        device,
        state: device.state,
        history: [],
        deviceName,
        sessionBoostCount: 0,
      },
    });

    device.onUpdate((state) => {
      const slot = this.snap.peakPro;
      if (!slot || slot.device !== device) return;
      const heating = isHeating(state);
      let history = slot.history;
      let sessionBoostCount = slot.sessionBoostCount;

      if (heating && !this.wasHeating) {
        history = [];
        sessionBoostCount = 0;
        const custom = this.snap.activeCustom;
        const ap = activeProfileOf(state);
        this.historySessionId = sessionHistory.begin({
          deviceName: state.name ?? deviceName,
          profileName: custom?.name ?? ap.name,
          targetFahrenheit: custom?.fahrenheit ?? ap.fahrenheit,
          plannedSeconds: custom?.seconds ?? ap.seconds,
          batteryPercent: state.batteryPercent,
        });
      } else if (!heating && this.wasHeating) {
        sessionHistory.finish(this.historySessionId, state.batteryPercent);
        this.historySessionId = undefined;
      }
      this.wasHeating = heating;

      const f = state.temperatureFahrenheit;
      if (f !== undefined) {
        const last = history[history.length - 1];
        if (heating || !last || Math.abs(last.f - f) >= 1) {
          const sample: TempSample = { t: Date.now(), f };
          history = [...history, sample];
          if (history.length > MAX_LIVE_SAMPLES) history = history.slice(history.length - MAX_LIVE_SAMPLES);
          if (heating) sessionHistory.append(sample, this.historySessionId);
        }
      }

      this.set({
        peakPro: { ...slot, state, history, sessionBoostCount },
      });
      this.pushRigColors(state);
    });
  }

  private pushRigColors(state: PeakProState) {
    const c = activeProfileOf(state).color ?? state.lanternColor;
    if (!c) {
      settings.setRigColors(null);
      return;
    }
    const hex = `#${[c.red, c.green, c.blue].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    settings.setRigColors({ a: hex, b: "#1d2f4a", c: "#2a1d4a" });
  }

  // ---- Profiles & Session Commands ------------------------------------------

  visibleProfiles(): Profile[] {
    const slot = this.snap.peakPro;
    if (!slot) return [];
    const orig = this.customScratchSnapshot?.profile;
    if (!this.snap.activeCustom || !orig) return slot.state.profiles;
    return slot.state.profiles.map((p) => (p.slot === CUSTOM_SCRATCH_SLOT ? orig : p));
  }

  async selectDeviceProfile(profileSlot: number) {
    const slot = this.snap.peakPro;
    if (!slot || isHeating(slot.state)) return;
    this.set({ selectedCustom: undefined });
    await this.run("Profile", async () => {
      if (this.customScratchSnapshot) {
        await this.restoreScratchSlot(slot.device, this.customScratchSnapshot);
        this.customScratchSnapshot = null;
        this.preparedCustomId = undefined;
        this.set({ activeCustom: undefined });
      }
      await slot.device.selectProfileWithLightPreview(profileSlot);
    });
  }

  async selectCustomProfile(p: CustomProfile) {
    const slot = this.snap.peakPro;
    if (!slot || isHeating(slot.state)) return;
    this.set({ selectedCustom: p });
    await this.run("Custom profile", async () => {
      const snapshot = this.captureScratchSnapshot(slot.state);
      this.customScratchSnapshot = snapshot;
      this.set({ activeCustom: p });
      await this.applyCustomProfile(slot.device, p);
      this.preparedCustomId = p.id;
    });
  }

  clearCustomSelection(id: string) {
    if (this.snap.selectedCustom?.id === id) this.set({ selectedCustom: undefined });
    if (this.snap.activeCustom?.id === id) this.set({ activeCustom: undefined });
  }

  async startSession() {
    const slot = this.snap.peakPro;
    if (!slot) return;
    const custom = this.snap.selectedCustom;
    if (custom) {
      await this.startCustom(custom);
    } else {
      await this.run("Start", () => slot.device.startSession());
    }
  }

  async startCustom(p: CustomProfile) {
    const slot = this.snap.peakPro;
    if (!slot) throw new Error("Peak Pro is not connected.");
    if (isHeating(slot.state)) throw new Error("A session is already running.");

    const snapshot =
      this.preparedCustomId === p.id && this.customScratchSnapshot
        ? this.customScratchSnapshot
        : this.captureScratchSnapshot(slot.state);
    this.customScratchSnapshot = snapshot;

    try {
      this.set({ activeCustom: p, selectedCustom: p });
      await this.applyCustomProfile(slot.device, p);
      await sleep(300);
      await slot.device.startSession();
      await sleep(500);
      await slot.device.refreshFast();
      if (!isHeating(slot.device.state)) throw new Error("Device did not confirm heating.");
    } catch (e) {
      await this.restoreScratchSlot(slot.device, snapshot);
      this.customScratchSnapshot = null;
      this.preparedCustomId = undefined;
      this.set({ activeCustom: undefined });
      throw e;
    }

    void this.restoreAfterHeating(slot.device, snapshot);
  }

  async startRemoteProfile(profileId: string): Promise<string> {
    const slot = this.snap.peakPro;
    if (!slot || !slot.state.connected) throw new Error("The Peak Pro is not connected and ready.");
    if (profileId.startsWith("device:")) {
      const s = Number(profileId.slice("device:".length));
      if (!Number.isInteger(s) || s < 0 || s > 3) throw new Error("Invalid device profile.");
      const name = this.visibleProfiles()[s]?.name || `Profile ${s + 1}`;
      await slot.device.setActiveProfile(s);
      await sleep(200);
      await slot.device.startSession();
      await sleep(400);
      await slot.device.refreshFast();
      return `Starting ${name}.`;
    }
    if (profileId.startsWith("custom:")) {
      const id = profileId.slice("custom:".length);
      const profile = customProfiles.getSnapshot().find((p) => p.id === id);
      if (!profile) throw new Error("That custom profile no longer exists.");
      await this.startCustom(profile);
      return `Starting ${profile.name}.`;
    }
    throw new Error("That profile is no longer available.");
  }

  async startRemoteTemp(fahrenheit: number, seconds: number): Promise<string> {
    const slot = this.snap.peakPro;
    if (!slot || !slot.state.connected) throw new Error("The Peak Pro is not connected and ready.");
    const safeF = Math.min(Math.max(fahrenheit, 350), 630);
    const safeS = Math.min(Math.max(seconds, 15), 180);
    await this.startCustom({
      id: `voice-${Date.now()}`,
      name: `Voice ${Math.round(safeF)}°`,
      fahrenheit: safeF,
      seconds: safeS,
    });
    return `Starting ${Math.round(safeF)}°F for ${Math.round(safeS)} seconds.`;
  }

  async stopSession() {
    const slot = this.snap.peakPro;
    if (!slot) return;
    await this.run("Stop", () => slot.device.stopSession());
  }

  async boost() {
    const slot = this.snap.peakPro;
    if (!slot) return;
    await this.run("Boost", async () => {
      await slot.device.boost();
      const cur = this.snap.peakPro;
      if (cur) {
        this.set({ peakPro: { ...cur, sessionBoostCount: cur.sessionBoostCount + 1 } });
      }
      sessionHistory.recordAdjustment(this.historySessionId);
    });
  }

  private captureScratchSnapshot(state: PeakProState): CustomScratchSnapshot {
    if (this.customScratchSnapshot) return this.customScratchSnapshot;
    return {
      profile: state.profiles.find((x) => x.slot === CUSTOM_SCRATCH_SLOT),
      activeSlot: state.activeProfile,
    };
  }

  private async applyCustomProfile(device: PeakProDevice, p: CustomProfile) {
    await device.setProfileTemperature(CUSTOM_SCRATCH_SLOT, p.fahrenheit);
    await device.setProfileDuration(CUSTOM_SCRATCH_SLOT, p.seconds);
    await device.setActiveProfile(CUSTOM_SCRATCH_SLOT);
  }

  private async restoreScratchSlot(device: PeakProDevice, snapshot: CustomScratchSnapshot) {
    try {
      if (snapshot.profile?.fahrenheit !== undefined) {
        await device.setProfileTemperature(CUSTOM_SCRATCH_SLOT, snapshot.profile.fahrenheit);
      }
      if (snapshot.profile?.seconds !== undefined) {
        await device.setProfileDuration(CUSTOM_SCRATCH_SLOT, snapshot.profile.seconds);
      }
      await device.setActiveProfile(snapshot.activeSlot);
    } catch { /* best effort */ }
  }

  private async restoreAfterHeating(device: PeakProDevice, snapshot: CustomScratchSnapshot) {
    let started = false;
    for (let i = 0; i < 40; i++) {
      if (isHeating(device.state)) {
        started = true;
        break;
      }
      await sleep(250);
    }
    if (started) {
      while (isHeating(device.state)) {
        await sleep(1000);
      }
    }
    await this.restoreScratchSlot(device, snapshot);
    this.customScratchSnapshot = null;
    this.preparedCustomId = undefined;
    this.set({ activeCustom: undefined });
  }

  async run(label: string, op: () => Promise<void>) {
    try {
      await op();
      const slot = this.snap.peakPro;
      if (slot?.error) this.set({ peakPro: { ...slot, error: undefined } });
    } catch (e) {
      const slot = this.snap.peakPro;
      if (slot) this.set({ peakPro: { ...slot, error: `${label}: ${(e as Error).message}` } });
    }
  }
}

function describeError(e: unknown): string {
  if (e instanceof Error) {
    const k = (e as { kind?: string }).kind;
    if (k === "timeout") return "Peak Pro timed out. Is it on, nearby, and closed in the official Puffco app?";
    if (k === "authenticationFailed") return "Peak Pro refused the handshake.";
    if (e.name === "NetworkError") return "Peak Pro dropped the connection during setup. Try again.";
    return `Peak Pro: ${e.message}`;
  }
  return "Peak Pro: connection failed";
}

export const store = new PeakTalkStore();
export const useRigs = () => useSyncExternalStore(store.subscribe, store.getSnapshot);
