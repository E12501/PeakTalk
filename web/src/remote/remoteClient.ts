import { useSyncExternalStore } from "react";
import {
  type RemoteCommand,
  type RemoteReply,
  codeFromPairingText,
  commandTopic,
  publishTopic,
  replyTopic,
  signCommand,
  subscribeTopic,
  verifyReply,
} from "./remoteLink";

const CLIENT_CODE_KEY = "peaktalk.remote.clientCode";

export interface RemoteClientSnapshot {
  code: string;
  streamOpen: boolean;
  reply: RemoteReply | null;
  status: string;
  waiting: boolean;
  lastReplyAt: number | null;
}

function loadSavedCode(): string {
  try {
    return localStorage.getItem(CLIENT_CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveCode(code: string) {
  try {
    if (code) localStorage.setItem(CLIENT_CODE_KEY, code);
    else localStorage.removeItem(CLIENT_CODE_KEY);
  } catch { /* ignore private browsing */ }
}

class RemoteClientStore {
  private snap: RemoteClientSnapshot;
  private listeners = new Set<() => void>();
  private unsubscribeStream: (() => void) | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private wantStatus = false;
  private pendingNonce: string | null = null;
  private openSeq = 0;

  constructor() {
    const saved = loadSavedCode();
    this.snap = {
      code: saved,
      streamOpen: false,
      reply: null,
      status: saved ? "Connecting…" : "Enter or scan a pairing code to connect.",
      waiting: false,
      lastReplyAt: null,
    };
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getSnapshot = () => this.snap;

  private set(patch: Partial<RemoteClientSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  get hostReachable(): boolean {
    return this.snap.lastReplyAt !== null && Date.now() - this.snap.lastReplyAt < 35_000;
  }

  get controlsEnabled(): boolean {
    return this.snap.streamOpen && this.hostReachable && this.snap.reply?.rigConnected === true && !this.snap.waiting;
  }

  setCode(text: string) {
    this.close();
    const clean = codeFromPairingText(text);
    saveCode(clean);
    this.set({
      code: clean,
      reply: null,
      lastReplyAt: null,
      status: clean ? "Connecting…" : "Enter or scan a pairing code to connect.",
    });
    if (clean) void this.open();
  }

  async open() {
    const code = this.snap.code;
    if (!code || this.unsubscribeStream) return;
    const seq = ++this.openSeq;
    this.wantStatus = true;

    const topic = await replyTopic(code);
    if (seq !== this.openSeq || this.snap.code !== code) return;

    this.unsubscribeStream = subscribeTopic(topic, {
      since: "30s",
      onState: (open) => {
        this.set({ streamOpen: open });
        if (open && this.wantStatus) {
          this.wantStatus = false;
          void this.send("status");
        }
      },
      onMessage: (text) => {
        void this.receive(text);
      },
    });

    const schedulePoll = () => {
      this.pollTimer = setTimeout(() => {
        if (!this.unsubscribeStream) return;
        if (this.snap.streamOpen && !this.snap.waiting) {
          void this.send("status", true);
        }
        schedulePoll();
      }, this.snap.reply?.heating ? 5000 : 15000);
    };
    schedulePoll();
  }

  close() {
    this.openSeq++;
    this.unsubscribeStream?.();
    this.unsubscribeStream = null;
    if (this.timeoutTimer) clearTimeout(this.timeoutTimer);
    this.timeoutTimer = null;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.pendingNonce = null;
    this.wantStatus = false;
    this.set({ streamOpen: false, waiting: false });
  }

  async send(command: string, quiet = false) {
    const code = this.snap.code;
    if (!code) return;
    if (this.snap.waiting && command !== "stop") return;

    const now = Math.floor(Date.now() / 1000);
    const nonce = crypto.randomUUID();
    const message: RemoteCommand = {
      c: command,
      t: now,
      n: nonce,
      s: await signCommand(code, command, now, nonce),
    };

    this.pendingNonce = nonce;
    this.set({
      waiting: true,
      ...(quiet ? {} : { status: "Sent. Waiting for the host…" }),
    });

    if (this.timeoutTimer) clearTimeout(this.timeoutTimer);
    this.timeoutTimer = setTimeout(() => {
      if (this.pendingNonce !== nonce) return;
      this.pendingNonce = null;
      this.set({
        waiting: false,
        status: "No answer. The host's app may be closed, or remote control is off.",
      });
    }, 15_000);

    try {
      const topic = await commandTopic(code);
      await publishTopic(topic, JSON.stringify(message));
    } catch {
      if (this.pendingNonce !== nonce) return;
      if (this.timeoutTimer) clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
      this.pendingNonce = null;
      this.set({
        waiting: false,
        status: "Couldn't send. Check your internet connection.",
      });
    }
  }

  private async receive(raw: string) {
    let r: RemoteReply;
    try {
      r = JSON.parse(raw) as RemoteReply;
    } catch {
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - r.t) > 60) return;
    if (r.n !== this.pendingNonce) return;
    if (!(await verifyReply(this.snap.code, r))) return;

    if (this.timeoutTimer) clearTimeout(this.timeoutTimer);
    this.timeoutTimer = null;
    this.pendingNonce = null;
    this.set({
      reply: r,
      lastReplyAt: Date.now(),
      waiting: false,
      status: r.msg,
    });
  }
}

export const remoteClient = new RemoteClientStore();
export const useRemoteClient = () => useSyncExternalStore(remoteClient.subscribe, remoteClient.getSnapshot);
