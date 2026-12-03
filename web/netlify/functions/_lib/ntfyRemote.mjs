import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const NTFY_SERVER = "https://ntfy.sh";

export function normalizeCode(code) {
  return String(code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function hmacHex(code, message) {
  return createHmac("sha256", Buffer.from(normalizeCode(code), "utf8"))
    .update(message, "utf8")
    .digest("hex");
}

export function commandTopic(code) {
  return `peaktalk-c-${sha256Hex(`cmd:${normalizeCode(code)}`).slice(0, 32)}`;
}

export function replyTopic(code) {
  return `peaktalk-r-${sha256Hex(`rep:${normalizeCode(code)}`).slice(0, 32)}`;
}

export function replyMessage(reply) {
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

  return fields.map((f) => `${Buffer.byteLength(f, "utf8")}:${f}`).join("");
}

export function verifyReply(code, reply) {
  if (!reply?.s || typeof reply.s !== "string") return false;
  const expected = hmacHex(code, replyMessage(reply));
  const a = Buffer.from(reply.s, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * Signs a short-lived stateless call session payload so Twilio webhooks need no database.
 */
export function signState(secret, payload) {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacHex(secret, `state:${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifyState(secret, token) {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expected = hmacHex(secret, `state:${encoded}`);
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0 || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Opens the reply stream, sends a signed command, and waits for the matching reply from PeakTalk Host.
 */
export async function sendRemoteCommand(code, command, timeoutMs = 4500) {
  const clean = normalizeCode(code);
  if (!clean) throw new Error("PEAKTALK_PAIRING_CODE is not configured.");

  const now = Math.floor(Date.now() / 1000);
  const nonce = randomUUID();
  const cmdPayload = {
    c: command,
    t: now,
    n: nonce,
    s: hmacHex(clean, `${command}|${now}|${nonce}`),
  };

  const cTopic = commandTopic(clean);
  const rTopic = replyTopic(clean);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const streamRes = await fetch(`${NTFY_SERVER}/${rTopic}/json?since=2s`, {
      signal: controller.signal,
    });
    if (!streamRes.ok || !streamRes.body) {
      throw new Error(`Relay stream failed (${streamRes.status}).`);
    }

    const postRes = await fetch(`${NTFY_SERVER}/${cTopic}`, {
      method: "POST",
      body: JSON.stringify(cmdPayload),
      signal: controller.signal,
    });
    if (!postRes.ok) {
      throw new Error(`Relay publish failed (${postRes.status}).`);
    }

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.event !== "message" || typeof event.message !== "string") continue;
        let reply;
        try { reply = JSON.parse(event.message); } catch { continue; }
        const age = Math.abs(Math.floor(Date.now() / 1000) - Number(reply.t || 0));
        if (reply.n === nonce && age <= 60 && verifyReply(clean, reply)) {
          return reply;
        }
      }
    }
    throw new Error("PeakTalk host didn't reply in time.");
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("PeakTalk host didn't reply. Make sure Host mode is on in your PeakTalk app.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
