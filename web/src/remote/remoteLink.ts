export interface RemoteCommand {
  c: string;
  t: number;
  n: string;
  s: string;
}

export interface RemoteProfile {
  id: string;
  name: string;
  fahrenheit?: number | null;
  seconds?: number | null;
  isCustom: boolean;
}

export interface RemoteReply {
  cmd: string;
  n: string;
  ok: boolean;
  msg: string;
  battery?: number | null;
  bowl?: number | null;
  heating: boolean;
  state: string;
  rigConnected: boolean;
  activeProfile?: string | null;
  target?: number | null;
  remaining?: number | null;
  profiles: RemoteProfile[];
  t: number;
  s: string;
}

export const NTFY_SERVER = "https://ntfy.sh";

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const encoder = new TextEncoder();

export function makeCode(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const groups: string[] = [];
  for (let g = 0; g < 5; g++) {
    let part = "";
    for (let i = 0; i < 4; i++) {
      part += CODE_ALPHABET[bytes[g * 4 + i]! % CODE_ALPHABET.length]!;
    }
    groups.push(part);
  }
  return groups.join("-");
}

export function normalizeCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function formatCode(code: string): string {
  const clean = normalizeCode(code);
  if (clean.length !== 20) return code.trim();
  return clean.match(/.{1,4}/g)?.join("-") ?? clean;
}

/**
 * Extracts a normalized pairing code from a raw code, `peaktalk:<code>`,
 * `peaktalk://remote?code=...`, or an `http(s)://.../?code=...` URL.
 */
export function codeFromPairingText(pairingText: string): string {
  const trimmed = pairingText.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();

  if (lower.startsWith("peaktalk:")) {
    if (lower.startsWith("peaktalk://")) {
      try {
        const u = new URL(trimmed);
        const q = u.searchParams.get("code") ?? u.searchParams.get("remote");
        if (q) return normalizeCode(q);
      } catch { /* fall through */ }
    }
    return normalizeCode(trimmed.slice("peaktalk:".length));
  }

  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    try {
      const u = new URL(trimmed);
      const direct = u.searchParams.get("code") ?? u.searchParams.get("remote");
      if (direct) return normalizeCode(direct);
      const qIndex = u.hash.indexOf("?");
      if (qIndex >= 0) {
        const params = new URLSearchParams(u.hash.slice(qIndex + 1));
        const frag = params.get("code") ?? params.get("remote");
        if (frag) return normalizeCode(frag);
      }
    } catch { /* ignore invalid URL */ }
    return "";
  }

  return normalizeCode(trimmed);
}

export function pairingUrl(code: string, baseUrl?: string): string {
  const clean = normalizeCode(code);
  if (!clean) return "";
  const fallback = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "https://peaktalk.app/";
  const u = new URL(baseUrl ?? fallback);
  u.searchParams.set("code", clean);
  u.hash = "";
  return u.toString();
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return toHex(digest);
}

async function importHmacKey(code: string, usage: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(normalizeCode(code)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usage,
  );
}

async function hmacHex(code: string, message: string): Promise<string> {
  const key = await importHmacKey(code, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toHex(sig);
}

async function verifyHex(signature: string, code: string, message: string): Promise<boolean> {
  const sigBytes = fromHex(signature);
  if (!sigBytes) return false;
  const key = await importHmacKey(code, ["verify"]);
  const copy = new Uint8Array(sigBytes.length);
  copy.set(sigBytes);
  return crypto.subtle.verify("HMAC", key, copy, encoder.encode(message));
}

export async function commandTopic(code: string): Promise<string> {
  const h = await sha256Hex(`cmd:${normalizeCode(code)}`);
  return `peaktalk-c-${h.slice(0, 32)}`;
}

export async function replyTopic(code: string): Promise<string> {
  const h = await sha256Hex(`rep:${normalizeCode(code)}`);
  return `peaktalk-r-${h.slice(0, 32)}`;
}

export async function signCommand(code: string, command: string, time: number, nonce: string): Promise<string> {
  return hmacHex(code, `${command}|${time}|${nonce}`);
}

export async function verifyCommand(code: string, cmd: RemoteCommand): Promise<boolean> {
  return verifyHex(cmd.s, code, `${cmd.c}|${cmd.t}|${cmd.n}`);
}

export function replyMessage(reply: RemoteReply): string {
  const profileText = (reply.profiles ?? [])
    .map((p) => [p.id, p.name, String(p.fahrenheit ?? -1), String(p.seconds ?? -1), String(p.isCustom)].join("|"))
    .join("~");

  const fields = [
    reply.cmd,
    reply.n,
    String(reply.ok),
    reply.msg,
    String(reply.battery ?? -1),
    String(reply.bowl ?? -1),
    String(reply.heating),
    reply.state,
    String(reply.rigConnected),
    reply.activeProfile ?? "",
    String(reply.target ?? -1),
    String(reply.remaining ?? -1),
    profileText,
    String(reply.t),
  ];

  return fields.map((f) => `${encoder.encode(f).length}:${f}`).join("");
}

export async function signReply(code: string, reply: RemoteReply): Promise<string> {
  return hmacHex(code, replyMessage(reply));
}

export async function verifyReply(code: string, reply: RemoteReply): Promise<boolean> {
  return verifyHex(reply.s, code, replyMessage(reply));
}

export async function publishTopic(topic: string, body: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    // Plain POST without custom Content-Type avoids CORS preflight on ntfy.sh.
    const res = await fetch(`${NTFY_SERVER}/${topic}`, {
      method: "POST",
      body,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
}

export function subscribeTopic(
  topic: string,
  opts: { since?: string; onState: (open: boolean) => void; onMessage: (text: string) => void },
): () => void {
  let closed = false;
  const query = opts.since ? `?since=${encodeURIComponent(opts.since)}` : "";
  const es = new EventSource(`${NTFY_SERVER}/${topic}/sse${query}`);

  const handleOpen = () => {
    if (!closed) opts.onState(true);
  };

  es.addEventListener("open", handleOpen);
  es.onopen = handleOpen;

  es.addEventListener("message", (event) => {
    if (closed) return;
    try {
      const parsed = JSON.parse(event.data) as { event?: string; message?: string };
      if (parsed.event === "message" && typeof parsed.message === "string") {
        opts.onMessage(parsed.message);
      }
    } catch { /* ignore non-JSON events */ }
  });

  es.onerror = () => {
    if (!closed) opts.onState(false);
  };

  return () => {
    closed = true;
    es.close();
    opts.onState(false);
  };
}
