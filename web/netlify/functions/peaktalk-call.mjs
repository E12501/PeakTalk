import { sendRemoteCommand, signState, verifyState } from "./_lib/ntfyRemote.mjs";
import { checkPinInText, interpretVoiceInput } from "./_lib/dabMan.mjs";

const VOICE = "Polly.Matthew-Neural";

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function twiml(inner) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

function gatherTwiml({ actionUrl, sayText, timeout = 6, silent = false }) {
  const sayBlock = !silent && sayText ? `<Say voice="${VOICE}">${escapeXml(sayText)}</Say>` : "";
  const fallback = silent
    ? `<Redirect method="POST">${escapeXml(actionUrl)}</Redirect>`
    : `<Say voice="${VOICE}">Still there, man? Hit me up whenever you're ready. Peace.</Say><Hangup/>`;
  return twiml(
    `<Gather input="speech dtmf" timeout="${timeout}" speechTimeout="auto" actionOnEmptyResult="true" action="${escapeXml(actionUrl)}" method="POST">` +
      sayBlock +
      `</Gather>` +
      fallback,
  );
}

function normalizePhone(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

function isCallerAllowed(from, env) {
  const raw = String(env.ALLOWED_CALLERS || "").trim();
  if (!raw) return true;
  const list = raw.split(",").map((x) => normalizePhone(x.trim())).filter(Boolean);
  if (list.length === 0) return true;
  return list.includes(normalizePhone(from));
}

function hasPinConfigured(env) {
  return Boolean(String(env.VOICE_PIN || "").trim() || String(env.GUEST_PIN || "").trim());
}

function verifyAnyPin(text, env) {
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

function formatStatusReply(r) {
  if (!r.rigConnected) {
    return "Your phone answered, but your Peak Pro isn't connected right now, man.";
  }
  const parts = [];
  if (r.heating) {
    parts.push(`Your rig is ${r.state.toLowerCase()}`);
    if (r.bowl != null) parts.push(`at ${r.bowl} degrees`);
    if (r.target != null) parts.push(`heading to ${r.target}`);
    if (r.remaining != null) parts.push(`with ${r.remaining} seconds left`);
  } else {
    parts.push("Your Peak Pro is chillin' and ready");
    if (r.bowl != null) parts.push(`at ${r.bowl} degrees`);
  }
  if (r.battery != null) parts.push(`battery's at ${r.battery} percent`);
  return parts.join(", ") + ".";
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
  if (!pairingCode) {
    return twiml(`<Say voice="${VOICE}">Hey, Dab Man here, looks like your PeakTalk pairing code isn't set up in Netlify yet.</Say><Hangup/>`);
  }

  const reqUrl = new URL(req.url);
  const baseActionUrl = `${reqUrl.origin}${reqUrl.pathname}`;
  const rawBody = await req.text();
  const form = new URLSearchParams(rawBody);

  const from = form.get("From") || "";
  const speech = (form.get("SpeechResult") || "").trim();
  const digits = (form.get("Digits") || "").trim();
  const stateToken = reqUrl.searchParams.get("state");

  if (!isCallerAllowed(from, env)) {
    return twiml(`<Say voice="${VOICE}">Sorry dude, this number isn't on the list for PeakTalk.</Say><Hangup/>`);
  }

  if (!String(env.ALLOWED_CALLERS || "").trim() && !hasPinConfigured(env)) {
    return twiml(
      `<Say voice="${VOICE}">Quick safety check: set ALLOWED_CALLERS or VOICE_PIN in Netlify before calling Dab Man.</Say><Hangup/>`,
    );
  }

  const prior = stateToken ? verifyState(pairingCode, stateToken) : null;
  const nowSec = Math.floor(Date.now() / 1000);
  const session =
    prior && prior.exp > nowSec
      ? prior
      : {
          authed: !hasPinConfigured(env),
          pendingCmd: null,
          pendingLabel: null,
          watching: false,
          watchCount: 0,
          exp: nowSec + 600,
        };

  const makeAction = (next) => {
    const token = signState(pairingCode, { ...next, exp: Math.floor(Date.now() / 1000) + 600 });
    return `${baseActionUrl}?state=${encodeURIComponent(token)}`;
  };

  // Initial greeting when call connects
  if (!prior && !speech && !digits) {
    if (!session.authed) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "Hello, Dab Man here. Ready for your pin phrase whenever you are.",
      });
    }
    return gatherTwiml({
      actionUrl: makeAction(session),
      sayText: "Hello, Dab Man here. What are we smoking on today, or ask me for a concentrate suggestion.",
    });
  }

  const rawInput =
    speech ||
    (digits === "1" ? "confirm" : digits === "2" ? "cancel" : digits === "*" ? "stop" : digits === "#" ? "status" : digits);

  // Silent wait while heating: no intermediate temp announcements, only announce when target temp is reached
  if (session.watching && !rawInput) {
    const nextCount = (session.watchCount || 0) + 1;
    try {
      const status = await sendRemoteCommand(pairingCode, "status", 3800);
      if (!status.heating) {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Session's all wrapped up, man. Anything else you need?",
        });
      }
      const atTemp = status.target != null && status.bowl != null && status.bowl >= status.target - 8;
      if (atTemp || status.state === "Active") {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Cheers! Your dab has reached temperature. Is there anything else you need?",
        });
      }
      if (nextCount >= 20) {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Still warming up over here. Say status to check in, or hang up whenever you're ready.",
        });
      }
      return gatherTwiml({
        actionUrl: makeAction({ ...session, watchCount: nextCount }),
        silent: true,
        timeout: 4,
      });
    } catch {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
        sayText: "Lost touch with your phone for a sec. Say status to check back in.",
      });
    }
  }

  // PIN verification
  let utterance = rawInput;
  if (!session.authed) {
    const pinCheck = verifyAnyPin(rawInput, env);
    if (!pinCheck.matched) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "Hmm, that pin didn't match, man. Try saying your pin phrase one more time.",
      });
    }
    session.authed = true;
    utterance = pinCheck.cleaned;
    if (!utterance) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "Sweet, you're unlocked. What concentrate are we hitting, or tell me what temp you want.",
      });
    }
  }

  if (/\b(hang up|goodbye|bye|done|thanks|thank you|i'm good|im good|all good|nothing else|nope|that's it|thats it)\b/i.test(utterance) && !session.pendingCmd) {
    return twiml(`<Say voice="${VOICE}">Cheers man, enjoy the sesh! Catch you later.</Say><Hangup/>`);
  }

  // Fetch host profiles for matching
  let profiles = [];
  try {
    const st = await sendRemoteCommand(pairingCode, "status", 3200);
    profiles = st.profiles || [];
  } catch { /* proceed with empty profiles */ }

  const intent = await interpretVoiceInput(utterance, profiles, env);

  // Pending confirmation handling
  if (session.pendingCmd) {
    if (intent.kind === "confirm") {
      try {
        const res = await sendRemoteCommand(pairingCode, session.pendingCmd, 4500);
        const nextSession = { ...session, pendingCmd: null, pendingLabel: null, watching: res.ok && res.heating, watchCount: 0 };
        if (!res.ok) {
          return gatherTwiml({
            actionUrl: makeAction({ ...nextSession, watching: false }),
            sayText: `${res.msg} Wanna try something else?`,
          });
        }
        return gatherTwiml({
          actionUrl: makeAction(nextSession),
          sayText: "Firing it up now. Hang tight and I'll let you know when it's ready.",
          timeout: 4,
        });
      } catch (e) {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, pendingCmd: null, pendingLabel: null }),
          sayText: e.message || "Couldn't reach the rig right now, man.",
        });
      }
    }
    if (intent.kind === "cancel") {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: null, pendingLabel: null }),
        sayText: "No worries, cancelled that. What else are you thinking?",
      });
    }
  }

  switch (intent.kind) {
    case "stop": {
      try {
        await sendRemoteCommand(pairingCode, "stop", 4000);
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0, pendingCmd: null }),
          sayText: "Stopped the heat, man. Anything else you need?",
        });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "boost": {
      try {
        await sendRemoteCommand(pairingCode, "boost", 4000);
        return gatherTwiml({
          actionUrl: makeAction(session),
          sayText: "Boosted it up for you. Anything else?",
          timeout: 5,
        });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "stealth":
    case "lantern": {
      const cmd = `${intent.kind}:${intent.on ? "on" : "off"}`;
      try {
        const res = await sendRemoteCommand(pairingCode, cmd, 4000);
        return gatherTwiml({ actionUrl: makeAction(session), sayText: `${res.msg} Anything else you need?` });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "status": {
      try {
        const res = await sendRemoteCommand(pairingCode, "status", 4000);
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: res.heating, watchCount: 0 }),
          sayText: `${formatStatusReply(res)}`,
        });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "watch": {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, watching: true, watchCount: 0 }),
        sayText: "Cool, I'll hang tight and holler when it hits temp.",
        timeout: 4,
      });
    }
    case "startProfile": {
      const cmd = `start:${intent.profile.id}`;
      const tempText = intent.profile.fahrenheit != null ? ` at ${intent.profile.fahrenheit} degrees` : "";
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: cmd, pendingLabel: intent.profile.name, watching: false }),
        sayText: `Got ${intent.profile.name}${tempText} queued up. Say confirm or press 1 to fire it up.`,
      });
    }
    case "startTemp": {
      const cmd = `startTemp:${intent.fahrenheit}:${intent.seconds}`;
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: cmd, pendingLabel: intent.label, watching: false }),
        sayText: `${intent.reason} Say confirm or press 1 to fire it up.`,
      });
    }
    case "advice": {
      const cmd = `startTemp:${intent.fahrenheit}:${intent.seconds}`;
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: cmd, pendingLabel: intent.label, watching: false }),
        sayText: intent.message,
      });
    }
    default:
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "Dab Man here — tell me what concentrate you're smoking, ask for a suggestion, or drop a temp like 505 for 50 seconds.",
      });
  }
};
