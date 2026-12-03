import { sendRemoteCommand, signState, verifyState } from "./_lib/ntfyRemote.mjs";
import { checkPinInText, interpretVoiceInput } from "./_lib/sommelier.mjs";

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

function gatherTwiml({ actionUrl, sayText, timeout = 5, finishOnKey = "" }) {
  return twiml(
    `<Gather input="speech dtmf" timeout="${timeout}" speechTimeout="auto" actionOnEmptyResult="true"${
      finishOnKey ? ` finishOnKey="${finishOnKey}"` : ""
    } action="${escapeXml(actionUrl)}" method="POST">` +
      `<Say voice="Polly.Joanna-Neural">${escapeXml(sayText)}</Say>` +
      `</Gather>` +
      `<Say voice="Polly.Joanna-Neural">I didn't catch that. Goodbye.</Say><Hangup/>`,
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
  const parts = [];
  if (!r.rigConnected) {
    return "Your phone answered, but your Peak Pro isn't connected right now.";
  }
  if (r.heating) {
    parts.push(`Your Peak Pro is ${r.state.toLowerCase()}`);
    if (r.bowl != null) parts.push(`at ${r.bowl} degrees`);
    if (r.target != null) parts.push(`heading to ${r.target}`);
    if (r.remaining != null) parts.push(`with ${r.remaining} seconds left`);
  } else {
    parts.push(`Peak Pro is ready`);
    if (r.bowl != null) parts.push(`at ${r.bowl} degrees`);
  }
  if (r.battery != null) parts.push(`battery ${r.battery} percent`);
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
    return twiml(`<Say voice="Polly.Joanna-Neural">PeakTalk pairing code is not configured yet.</Say><Hangup/>`);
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
    return twiml(`<Say voice="Polly.Joanna-Neural">Sorry, this number is not authorized for PeakTalk.</Say><Hangup/>`);
  }

  // If neither caller allowlist nor PIN is configured, refuse heating safety gap
  if (!String(env.ALLOWED_CALLERS || "").trim() && !hasPinConfigured(env)) {
    return twiml(
      `<Say voice="Polly.Joanna-Neural">For safety, set ALLOWED_CALLERS or VOICE_PIN in Netlify before calling PeakTalk.</Say><Hangup/>`,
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
          exp: nowSec + 600,
        };

  const makeAction = (next) => {
    const token = signState(pairingCode, { ...next, exp: Math.floor(Date.now() / 1000) + 600 });
    return `${baseActionUrl}?state=${encodeURIComponent(token)}`;
  };

  // First ring (no speech/digits and no prior state)
  if (!prior && !speech && !digits) {
    let intro = "PeakTalk ready.";
    try {
      const status = await sendRemoteCommand(pairingCode, "status", 3800);
      intro = formatStatusReply(status);
    } catch {
      intro = "PeakTalk line open, waiting on your host phone.";
    }

    if (!session.authed) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: `${intro} Say your PIN or passphrase to unlock controls.`,
      });
    }
    return gatherTwiml({
      actionUrl: makeAction(session),
      sayText: `${intro} Tell me what profile, concentrate, or temperature you want.`,
    });
  }

  const rawInput = speech || (digits === "1" ? "confirm" : digits === "2" ? "cancel" : digits === "*" ? "stop" : digits === "#" ? "status" : digits);

  // Live Ready Countdown polling while waiting on the line
  if (session.watching && !rawInput) {
    try {
      const status = await sendRemoteCommand(pairingCode, "status", 3800);
      if (!status.heating) {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false }),
          sayText: "Your session has finished. Say another command or hang up.",
        });
      }
      const atTemp = status.target != null && status.bowl != null && status.bowl >= status.target - 8;
      if (atTemp || status.state === "Active") {
        const rem = status.remaining != null ? ` ${status.remaining} seconds remaining.` : "";
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false }),
          sayText: `${status.bowl ?? status.target} degrees reached! Ready to hit.${rem} Say boost, stop, or hang up.`,
        });
      }
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: `At ${status.bowl ?? "..."} degrees, heating toward ${status.target ?? "target"}.`,
        timeout: 5,
      });
    } catch {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, watching: false }),
        sayText: "Couldn't reach the host just now. Say status to try again.",
      });
    }
  }

  // PIN verification if needed
  let utterance = rawInput;
  if (!session.authed) {
    const pinCheck = verifyAnyPin(rawInput, env);
    if (!pinCheck.matched) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "That PIN didn't match. Try saying your passphrase again.",
      });
    }
    session.authed = true;
    utterance = pinCheck.cleaned;
    if (!utterance) {
      return gatherTwiml({
        actionUrl: makeAction(session),
        sayText: "Unlocked. What profile, concentrate, or temperature would you like?",
      });
    }
  }

  if (/\b(hang up|goodbye|bye|done|thanks|thank you)\b/i.test(utterance)) {
    return twiml(`<Say voice="Polly.Joanna-Neural">Enjoy your session. Bye!</Say><Hangup/>`);
  }

  // Fetch host profiles only if needed for matching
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
        const nextSession = { ...session, pendingCmd: null, pendingLabel: null, watching: res.ok && res.heating };
        if (!res.ok) {
          return gatherTwiml({
            actionUrl: makeAction({ ...nextSession, watching: false }),
            sayText: `${res.msg} Try another command.`,
          });
        }
        return gatherTwiml({
          actionUrl: makeAction(nextSession),
          sayText: `${res.msg} Staying on the line for your ready countdown. Say boost, stop, or hang up anytime.`,
          timeout: 5,
        });
      } catch (e) {
        return gatherTwiml({
          actionUrl: makeAction({ ...session, pendingCmd: null, pendingLabel: null }),
          sayText: e.message || "Couldn't start the rig.",
        });
      }
    }
    if (intent.kind === "cancel") {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: null, pendingLabel: null }),
        sayText: "Okay, cancelled. What else would you like?",
      });
    }
  }

  switch (intent.kind) {
    case "stop": {
      try {
        const res = await sendRemoteCommand(pairingCode, "stop", 4000);
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: false, pendingCmd: null }),
          sayText: `${res.msg} Anything else?`,
        });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "boost": {
      try {
        const res = await sendRemoteCommand(pairingCode, "boost", 4000);
        return gatherTwiml({
          actionUrl: makeAction(session),
          sayText: `${res.msg}`,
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
        return gatherTwiml({ actionUrl: makeAction(session), sayText: `${res.msg} Anything else?` });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "status": {
      try {
        const res = await sendRemoteCommand(pairingCode, "status", 4000);
        return gatherTwiml({
          actionUrl: makeAction({ ...session, watching: res.heating }),
          sayText: `${formatStatusReply(res)}`,
        });
      } catch (e) {
        return gatherTwiml({ actionUrl: makeAction(session), sayText: e.message });
      }
    }
    case "watch": {
      return gatherTwiml({
        actionUrl: makeAction({ ...session, watching: true }),
        sayText: "Watching your temperature now.",
        timeout: 4,
      });
    }
    case "startProfile": {
      const cmd = `start:${intent.profile.id}`;
      const tempText = intent.profile.fahrenheit != null ? ` at ${intent.profile.fahrenheit} degrees` : "";
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: cmd, pendingLabel: intent.profile.name, watching: false }),
        sayText: `Start ${intent.profile.name}${tempText}? Say confirm or press 1 to heat.`,
      });
    }
    case "startTemp": {
      const cmd = `startTemp:${intent.fahrenheit}:${intent.seconds}`;
      return gatherTwiml({
        actionUrl: makeAction({ ...session, pendingCmd: cmd, pendingLabel: intent.label, watching: false }),
        sayText: `${intent.reason} Say confirm or press 1 to start heating.`,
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
        sayText: "You can say start rosin, heat to 505 for 50 seconds, check battery, boost, or stop.",
      });
  }
};
