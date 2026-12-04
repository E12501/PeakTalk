import { sendRemoteCommand, signState, verifyState } from "./_lib/ntfyRemote.mjs";
import { checkPinInText, interpretVoiceInput } from "./_lib/dabMan.mjs";

const DEFAULT_VOICE = "gcloud.en-US-Neural2-D";

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatSpokenText(text) {
  const safe = escapeXml(text)
    .replace(/\s*—\s*/g, ' <break time="240ms"/> ')
    .replace(/\.\.\./g, '<break time="300ms"/>')
    .replace(/([!?])\s+/g, '$1 <break time="220ms"/> ');
  return `<prosody rate="97%">${safe}</prosody>`;
}

function twiml(inner) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

function buildVoiceVerb(text, opts) {
  if (!text) return "";
  if (opts?.ttsBaseUrl && opts?.pairingCode && opts?.useGeminiTts) {
    const token = signState(opts.pairingCode, {
      text: String(text).slice(0, 500),
      exp: Math.floor(Date.now() / 1000) + 180,
    });
    const url = `${opts.ttsBaseUrl}?t=${encodeURIComponent(token)}`;
    return `<Play>${escapeXml(url)}</Play>`;
  }
  return `<Say voice="${escapeXml(opts?.voice || DEFAULT_VOICE)}">${formatSpokenText(text)}</Say>`;
}

function gatherTwiml({ actionUrl, sayText, voiceOpts, timeout = 7, silent = false }) {
  const sayBlock = !silent && sayText ? buildVoiceVerb(sayText, voiceOpts) : "";
  const fallback = silent
    ? `<Redirect method="POST">${escapeXml(actionUrl)}</Redirect>`
    : `${buildVoiceVerb("Still there, man? Hit me up whenever you're ready. Peace.", voiceOpts)}<Hangup/>`;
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

function appendTurn(history, userText, aiText) {
  const clip = (s, n = 110) => String(s || "").trim().slice(0, n);
  return [...(Array.isArray(history) ? history : []), { u: clip(userText), a: clip(aiText) }].slice(-4);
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
    VOICE_NAME: get("VOICE_NAME") || DEFAULT_VOICE,
    GEMINI_TTS_ENABLED: get("GEMINI_TTS_ENABLED") || "true",
  };
}

export default async (req) => {
  const env = getEnv();
  const voice = env.VOICE_NAME || DEFAULT_VOICE;
  const pairingCode = env.PEAKTALK_PAIRING_CODE;
  const reqUrl = new URL(req.url);
  const voiceOpts = {
    voice,
    pairingCode,
    ttsBaseUrl: `${reqUrl.origin}/.netlify/functions/peaktalk-tts`,
    useGeminiTts: Boolean(env.GEMINI_API_KEY) && env.GEMINI_TTS_ENABLED.toLowerCase() !== "false",
  };
  if (!pairingCode) {
    return twiml(`<Say voice="${escapeXml(voice)}">${formatSpokenText("Hey, Dab Man here. Looks like your PeakTalk pairing code isn't set up in Netlify yet.")}</Say><Hangup/>`);
  }

  const baseActionUrl = `${reqUrl.origin}${reqUrl.pathname}`;
  const rawBody = await req.text();
  const form = new URLSearchParams(rawBody);

  const from = form.get("From") || "";
  const speech = (form.get("SpeechResult") || "").trim();
  const digits = (form.get("Digits") || "").trim();
  const stateToken = reqUrl.searchParams.get("state");

  if (!isCallerAllowed(from, env)) {
    return twiml(`${buildVoiceVerb("Sorry dude, this number isn't on the list for PeakTalk.", voiceOpts)}<Hangup/>`);
  }

  if (!String(env.ALLOWED_CALLERS || "").trim() && !hasPinConfigured(env)) {
    return twiml(
      `${buildVoiceVerb("Quick safety check: set ALLOWED_CALLERS or VOICE_PIN in Netlify before calling Dab Man.", voiceOpts)}<Hangup/>`,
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
          history: [],
          exp: nowSec + 600,
        };

  const makeAction = (next) => {
    const token = signState(pairingCode, { ...next, exp: Math.floor(Date.now() / 1000) + 600 });
    return `${baseActionUrl}?state=${encodeURIComponent(token)}`;
  };

  // Initial greeting
  if (!prior && !speech && !digits) {
    if (!session.authed) {
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction(session),
        sayText: "Hello, Dab Man here. Ready for your pin phrase whenever you are.",
      });
    }
    return gatherTwiml({
      voiceOpts,
      actionUrl: makeAction(session),
      sayText: "Hello, Dab Man here. What are we smoking on today, or ask me whatever's on your mind.",
    });
  }

  const rawInput =
    speech ||
    (digits === "1" ? "confirm" : digits === "2" ? "cancel" : digits === "*" ? "stop" : digits === "#" ? "status" : digits);

  // Silent wait while heating: no intermediate temperature announcements
  if (session.watching && !rawInput) {
    const nextCount = (session.watchCount || 0) + 1;
    try {
      const status = await sendRemoteCommand(pairingCode, "status", 3800);
      if (!status.heating) {
        return gatherTwiml({
          voiceOpts,
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Session's all wrapped up, man. Anything else you need?",
        });
      }
      const atTemp = status.target != null && status.bowl != null && status.bowl >= status.target - 8;
      if (atTemp || status.state === "Active") {
        return gatherTwiml({
          voiceOpts,
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Cheers! Your dab has reached temperature. Is there anything else you need?",
        });
      }
      if (nextCount >= 20) {
        return gatherTwiml({
          voiceOpts,
          actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
          sayText: "Still warming up over here. Say status to check in, or hang up whenever you're good.",
        });
      }
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction({ ...session, watchCount: nextCount }),
        silent: true,
        timeout: 4,
      });
    } catch {
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction({ ...session, watching: false, watchCount: 0 }),
        sayText: "Lost touch with your phone for a sec. Say status to check back in.",
      });
    }
  }

  // PIN check
  let utterance = rawInput;
  if (!session.authed) {
    const pinCheck = verifyAnyPin(rawInput, env);
    if (!pinCheck.matched) {
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction(session),
        sayText: "Hmm, that pin didn't match, man. Try saying your pin phrase one more time.",
      });
    }
    session.authed = true;
    utterance = pinCheck.cleaned;
    if (!utterance) {
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction(session),
        sayText: "Sweet, you're in. What are we dabbing on, or just ask me whatever you want.",
      });
    }
  }

  if (
    /\b(hang up|goodbye|bye|done|thanks|thank you|i'm good|im good|all good|nothing else|nope|that's it|thats it)\b/i.test(utterance) &&
    !session.pendingCmd
  ) {
    return twiml(`${buildVoiceVerb("Cheers man, enjoy the sesh! Catch you later.", voiceOpts)}<Hangup/>`);
  }

  // Fetch live rig status + profiles so Gemini has real context
  let rigStatus = null;
  let profiles = [];
  try {
    rigStatus = await sendRemoteCommand(pairingCode, "status", 3200);
    profiles = rigStatus.profiles || [];
  } catch { /* proceed without live status */ }

  const intent = await interpretVoiceInput(utterance, profiles, env, {
    history: session.history,
    rigStatus,
  });

  // Pending confirmation handling
  if (session.pendingCmd) {
    if (intent.kind === "confirm") {
      try {
        const res = await sendRemoteCommand(pairingCode, session.pendingCmd, 4500);
        const replyMsg = res.ok
          ? "Firing it up now. Hang tight and I'll let you know when it's ready."
          : `${res.msg} Wanna try something else?`;
        const nextSession = {
          ...session,
          pendingCmd: null,
          pendingLabel: null,
          watching: res.ok && res.heating,
          watchCount: 0,
          history: appendTurn(session.history, utterance, replyMsg),
        };
        return gatherTwiml({
          voiceOpts,
          actionUrl: makeAction(nextSession),
          sayText: replyMsg,
          timeout: res.ok && res.heating ? 4 : 7,
        });
      } catch (e) {
        return gatherTwiml({
          voiceOpts,
          actionUrl: makeAction({ ...session, pendingCmd: null, pendingLabel: null }),
          sayText: e.message || "Couldn't reach the rig right now, man.",
        });
      }
    }
    if (intent.kind === "cancel") {
      const replyMsg = "No worries, cancelled that. What else are you thinking?";
      return gatherTwiml({
        voiceOpts,
        actionUrl: makeAction({
          ...session,
          pendingCmd: null,
          pendingLabel: null,
          history: appendTurn(session.history, utterance, replyMsg),
        }),
        sayText: replyMsg,
      });
    }
  }

  const respond = (sayText, patch = {}, timeout = 7) => {
    const nextSession = {
      ...session,
      ...patch,
      history: appendTurn(session.history, utterance, sayText),
    };
    return gatherTwiml({ voiceOpts, actionUrl: makeAction(nextSession), sayText, timeout });
  };

  switch (intent.kind) {
    case "stop": {
      try {
        await sendRemoteCommand(pairingCode, "stop", 4000);
        return respond("Stopped the heat, man. Anything else you need?", {
          watching: false,
          watchCount: 0,
          pendingCmd: null,
        });
      } catch (e) {
        return respond(e.message);
      }
    }
    case "boost": {
      try {
        await sendRemoteCommand(pairingCode, "boost", 4000);
        return respond("Boosted it up for you. Anything else?", {}, 5);
      } catch (e) {
        return respond(e.message);
      }
    }
    case "stealth":
    case "lantern": {
      const cmd = `${intent.kind}:${intent.on ? "on" : "off"}`;
      try {
        const res = await sendRemoteCommand(pairingCode, cmd, 4000);
        return respond(`${res.msg} Anything else you need?`);
      } catch (e) {
        return respond(e.message);
      }
    }
    case "status": {
      if (rigStatus) {
        return respond(formatStatusReply(rigStatus), { watching: rigStatus.heating, watchCount: 0 });
      }
      try {
        const res = await sendRemoteCommand(pairingCode, "status", 4000);
        return respond(formatStatusReply(res), { watching: res.heating, watchCount: 0 });
      } catch (e) {
        return respond(e.message);
      }
    }
    case "watch":
      return respond("Cool, I'll hang tight and holler when it hits temp.", { watching: true, watchCount: 0 }, 4);
    case "startProfile": {
      const cmd = `start:${intent.profile.id}`;
      const tempText = intent.profile.fahrenheit != null ? ` at ${intent.profile.fahrenheit} degrees` : "";
      return respond(`Got ${intent.profile.name}${tempText} queued up. Say confirm or press 1 to fire it up.`, {
        pendingCmd: cmd,
        pendingLabel: intent.profile.name,
        watching: false,
      });
    }
    case "startTemp": {
      const cmd = `startTemp:${intent.fahrenheit}:${intent.seconds}`;
      return respond(`${intent.reason} Say confirm or press 1 to fire it up.`, {
        pendingCmd: cmd,
        pendingLabel: intent.label,
        watching: false,
      });
    }
    case "advice": {
      const cmd = `startTemp:${intent.fahrenheit}:${intent.seconds}`;
      return respond(intent.message, {
        pendingCmd: cmd,
        pendingLabel: intent.label,
        watching: false,
      });
    }
    case "chat":
      return respond(intent.reply);
    default:
      return respond("I'm right here, man. Ask me anything, tell me what concentrate you've got, or drop a temp like 505 for 50 seconds.");
  }
};
