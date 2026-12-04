import { sendRemoteCommand } from "./_lib/ntfyRemote.mjs";
import { checkPinInText, interpretVoiceInput } from "./_lib/dabMan.mjs";

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function smsReply(text) {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(text)}</Message></Response>`,
    { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } },
  );
}

function normalizePhone(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

function isSenderAllowed(from, env) {
  const raw = String(env.ALLOWED_CALLERS || "").trim();
  if (!raw) return true;
  const list = raw.split(",").map((x) => normalizePhone(x.trim())).filter(Boolean);
  if (list.length === 0) return true;
  return list.includes(normalizePhone(from));
}

function verifyPin(text, env) {
  const mainPin = String(env.VOICE_PIN || "").trim();
  const guestPin = String(env.GUEST_PIN || "").trim();
  if (!mainPin && !guestPin) return { matched: true, cleaned: text };
  if (mainPin) {
    const r = checkPinInText(text, mainPin);
    if (r.matched) return r;
  }
  if (guestPin) {
    const r = checkPinInText(text, guestPin);
    if (r.matched) return r;
  }
  return { matched: false, cleaned: text };
}

function getEnv() {
  const get = (k) => {
    try {
      const n = globalThis.Netlify?.env?.get?.(k);
      if (n !== undefined && n !== "") return n;
    } catch { /* ignore */ }
    return process.env[k];
  };
  return {
    PEAKTALK_PAIRING_CODE: get("PEAKTALK_PAIRING_CODE") || "",
    ALLOWED_CALLERS: get("ALLOWED_CALLERS") || "",
    VOICE_PIN: get("VOICE_PIN") || "",
    GUEST_PIN: get("GUEST_PIN") || "",
    GEMINI_API_KEY: get("GEMINI_API_KEY") || "",
    GROQ_API_KEY: get("GROQ_API_KEY") || "",
  };
}

export default async (req) => {
  const env = getEnv();
  const pairingCode = env.PEAKTALK_PAIRING_CODE;
  if (!pairingCode) return smsReply("PeakTalk pairing code is not set in Netlify.");

  const form = new URLSearchParams(await req.text());
  const from = form.get("From") || "";
  const body = (form.get("Body") || "").trim();

  if (!isSenderAllowed(from, env)) {
    return smsReply("Unauthorized number for PeakTalk.");
  }

  const hasPin = Boolean(String(env.VOICE_PIN || "").trim() || String(env.GUEST_PIN || "").trim());
  if (!String(env.ALLOWED_CALLERS || "").trim() && !hasPin) {
    return smsReply("Safety lock: set ALLOWED_CALLERS or VOICE_PIN in Netlify env first.");
  }

  const pinCheck = verifyPin(body, env);
  if (!pinCheck.matched) {
    return smsReply("Include your PeakTalk PIN/passphrase in your message.");
  }

  let rigStatus = null;
  let profiles = [];
  try {
    rigStatus = await sendRemoteCommand(pairingCode, "status", 3000);
    profiles = rigStatus.profiles || [];
  } catch { /* proceed */ }

  const intent = await interpretVoiceInput(pinCheck.cleaned, profiles, env, { rigStatus });

  try {
    switch (intent.kind) {
      case "status": {
        const r = rigStatus ?? (await sendRemoteCommand(pairingCode, "status", 4000));
        if (!r.rigConnected) return smsReply("Host phone is online, but Peak Pro isn't connected.");
        const temp = r.bowl != null ? `${r.bowl}°F` : "—";
        const bat = r.battery != null ? ` · Battery ${r.battery}%` : "";
        return smsReply(
          r.heating
            ? `Peak Pro ${r.state}: ${temp} → ${r.target ?? "?"}°F (${r.remaining ?? "?"}s left)${bat}`
            : `Peak Pro ready at ${temp}${bat}`,
        );
      }
      case "boost": {
        const r = await sendRemoteCommand(pairingCode, "boost", 4000);
        return smsReply(r.msg);
      }
      case "stop": {
        const r = await sendRemoteCommand(pairingCode, "stop", 4000);
        return smsReply(r.msg);
      }
      case "stealth":
      case "lantern": {
        const r = await sendRemoteCommand(pairingCode, `${intent.kind}:${intent.on ? "on" : "off"}`, 4000);
        return smsReply(r.msg);
      }
      case "startProfile": {
        const r = await sendRemoteCommand(pairingCode, `start:${intent.profile.id}`, 4500);
        return smsReply(`${r.msg} (${r.bowl ?? "—"}°F, battery ${r.battery ?? "?"}%)`);
      }
      case "startTemp": {
        const r = await sendRemoteCommand(pairingCode, `startTemp:${intent.fahrenheit}:${intent.seconds}`, 4500);
        return smsReply(`${r.msg} (${intent.reason})`);
      }
      case "advice":
        return smsReply(intent.message);
      case "chat":
        return smsReply(intent.reply);
      default:
        return smsReply("Dab Man here — ask me anything, or text 'start rosin', 'heat 505 for 50s', 'battery', 'boost', or 'stop'.");
    }
  } catch (e) {
    return smsReply(e.message || "Couldn't reach PeakTalk Host.");
  }
};
