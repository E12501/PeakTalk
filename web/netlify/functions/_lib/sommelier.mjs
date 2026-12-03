const SOMMELIER_PROFILES = [
  {
    keywords: ["water hash", "full melt", "bubble hash", "ice wax"],
    fahrenheit: 455,
    seconds: 55,
    label: "Full Melt 455°",
    reason: "Gentle 455°F keeps delicate full-melt hash from scorching.",
  },
  {
    keywords: ["live rosin", "hash rosin", "rosin", "solventless"],
    fahrenheit: 475,
    seconds: 55,
    label: "Rosin 475°",
    reason: "475°F for 55 seconds preserves solventless rosin terpenes cleanly.",
  },
  {
    keywords: ["live resin", "resin", "sauce", "terp sugar", "sugar"],
    fahrenheit: 495,
    seconds: 50,
    label: "Live Resin 495°",
    reason: "495°F for 50 seconds balances live resin flavor and vapor density.",
  },
  {
    keywords: ["badder", "budder", "wax", "batter", "crumble"],
    fahrenheit: 510,
    seconds: 45,
    label: "Badder 510°",
    reason: "510°F for 45 seconds gives smooth, full vapor for badder and wax.",
  },
  {
    keywords: ["diamond", "diamonds", "shatter", "distillate", "thca"],
    fahrenheit: 535,
    seconds: 45,
    label: "Diamonds 535°",
    reason: "535°F for 45 seconds melts crystalline diamonds thoroughly.",
  },
  {
    keywords: ["low temp", "flavor", "terp", "terps", "tasty", "light"],
    fahrenheit: 475,
    seconds: 50,
    label: "Flavor 475°",
    reason: "475°F for 50 seconds maximizes flavor.",
  },
  {
    keywords: ["cloud", "clouds", "heavy", "big hit", "rip", "hot"],
    fahrenheit: 545,
    seconds: 45,
    label: "Clouds 545°",
    reason: "545°F for 45 seconds delivers thick vapor clouds.",
  },
];

export function clampFahrenheit(f) {
  return Math.min(Math.max(Math.round(f), 350), 630);
}

export function clampSeconds(s) {
  return Math.min(Math.max(Math.round(s), 15), 180);
}

/**
 * Deterministic, zero-cost Dab Sommelier & command parser.
 */
export function parseVoiceCommand(rawText, availableProfiles = []) {
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();

  if (!lower) return { kind: "help" };

  // Confirm / Cancel
  if (/^(1|yes|yeah|yep|yup|confirm|confirmed|go|go ahead|do it|start it|send it|ok|okay)\b/.test(lower)) {
    return { kind: "confirm" };
  }
  if (/^(2|no|nope|nah|cancel|nevermind|never mind|abort ask)\b/.test(lower)) {
    return { kind: "cancel" };
  }

  // Stop / Abort
  if (/\b(stop|abort|kill|turn off|shut off|cancel session|end session|end dab)\b/.test(lower)) {
    return { kind: "stop" };
  }

  // Boost
  if (/\b(boost|bump|hotter|more heat|turn it up)\b/.test(lower)) {
    return { kind: "boost" };
  }

  // Stealth / Lantern
  if (/\bstealth\b/.test(lower)) {
    const off = /\b(off|disable|normal)\b/.test(lower);
    return { kind: "stealth", on: !off };
  }
  if (/\blantern\b/.test(lower)) {
    const off = /\b(off|disable)\b/.test(lower);
    return { kind: "lantern", on: !off };
  }

  // Live countdown / wait
  if (/\b(wait|countdown|ready check|stay on|let me know|watch)\b/.test(lower)) {
    return { kind: "watch" };
  }

  // Status / Battery / Temperature
  if (
    /\b(status|battery|charge|how hot|temp|temperature|is it ready|ready yet|check rig|check my)\b/.test(lower) &&
    !/\b(start|heat|run|dab|set|make|fire|preheat)\b/.test(lower)
  ) {
    return { kind: "status" };
  }

  // Match against host's saved device/custom profiles first
  const sortedProfiles = [...availableProfiles].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));
  for (const p of sortedProfiles) {
    const name = String(p.name || "").trim().toLowerCase();
    if (name && lower.includes(name)) {
      return {
        kind: "startProfile",
        profile: p,
        reason: `Selected your "${p.name}" profile.`,
      };
    }
  }

  // Explicit temperature & optional duration
  // e.g. "heat to 505 for 50 seconds", "start 490 degrees", "260c for 45s"
  const tempMatch = lower.match(/\b(\d{3})\s*(?:°|deg|degrees|f|fahrenheit|c|celsius)?\b/);
  const secMatch = lower.match(/\b(\d{2,3})\s*(?:s|sec|secs|second|seconds)\b/);
  const minMatch = lower.match(/\b([1-3])\s*(?:m|min|mins|minute|minutes)\b/);

  if (tempMatch) {
    let rawTemp = Number(tempMatch[1]);
    const isCelsius = /\b\d{3}\s*(?:°\s*)?(?:c|celsius)\b/.test(lower) || rawTemp < 320;
    if (isCelsius && rawTemp >= 175 && rawTemp <= 335) {
      rawTemp = (rawTemp * 9) / 5 + 32;
    }
    if (rawTemp >= 340 && rawTemp <= 650) {
      const fahrenheit = clampFahrenheit(rawTemp);
      const seconds = secMatch
        ? clampSeconds(Number(secMatch[1]))
        : minMatch
          ? clampSeconds(Number(minMatch[1]) * 60)
          : 45;
      return {
        kind: "startTemp",
        fahrenheit,
        seconds,
        label: `${fahrenheit}°F`,
        reason: `Custom temperature ${fahrenheit}°F for ${seconds} seconds.`,
      };
    }
  }

  // Sommelier matching by concentrate or style
  const isQuestionOnly =
    /\b(what|which|recommend|suggest|should i|best temp|advice)\b/.test(lower) &&
    !/^\s*(please\s+)?(start|heat|fire|preheat|pack)\b/.test(lower);

  for (const item of SOMMELIER_PROFILES) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      if (isQuestionOnly) {
        return {
          kind: "advice",
          fahrenheit: item.fahrenheit,
          seconds: item.seconds,
          label: item.label,
          message: `${item.reason} Want me to start heating to ${item.fahrenheit}°F for ${item.seconds} seconds?`,
        };
      }
      return {
        kind: "startTemp",
        fahrenheit: item.fahrenheit,
        seconds: item.seconds,
        label: item.label,
        reason: item.reason,
      };
    }
  }

  // Generic "start a dab" / "heat up"
  if (/\b(start|dab|heat|preheat|fire up|session|rip)\b/.test(lower)) {
    const fallback = availableProfiles.find((p) => /balanced/i.test(p.name)) ?? availableProfiles[1] ?? availableProfiles[0];
    if (fallback) {
      return {
        kind: "startProfile",
        profile: fallback,
        reason: `Using your ${fallback.name} profile.`,
      };
    }
    return {
      kind: "startTemp",
      fahrenheit: 500,
      seconds: 45,
      label: "Balanced 500°",
      reason: "Balanced 500°F for 45 seconds.",
    };
  }

  return { kind: "help" };
}

/**
 * Optional free-tier LLM fallback (Gemini Flash or Groq) when deterministic parsing
 * gets a freeform/unrecognized phrase. Falls back gracefully with zero cost if no key is set.
 */
export async function interpretVoiceInput(rawText, availableProfiles = [], env = {}) {
  const deterministic = parseVoiceCommand(rawText, availableProfiles);
  if (deterministic.kind !== "help") return deterministic;

  const geminiKey = env.GEMINI_API_KEY;
  const groqKey = env.GROQ_API_KEY;
  if (!geminiKey && !groqKey) return deterministic;

  const profileSummary = availableProfiles
    .map((p) => `${p.name} (${p.fahrenheit ?? "?"}°F, ${p.seconds ?? "?"}s)`)
    .join(", ");

  const systemPrompt =
    `You are PeakTalk, a Puffco Peak Pro voice assistant. Profiles: [${profileSummary || "High Flavor, Balanced Flavor, Strong Vapor, Most Vapor"}]. ` +
    `Return ONLY valid JSON with one of: ` +
    `{"kind":"startTemp","fahrenheit":350-630,"seconds":15-180,"reason":"short"} | ` +
    `{"kind":"advice","fahrenheit":350-630,"seconds":15-180,"message":"short question offering to start"} | ` +
    `{"kind":"status"} | {"kind":"boost"} | {"kind":"stop"} | {"kind":"help"}.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    let jsonText = "";
    if (geminiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: `${systemPrompt}\nUser said: "${rawText}"` }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        jsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      }
    } else if (groqKey) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          response_format: { type: "json_object" },
          temperature: 0.2,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: rawText },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        jsonText = data?.choices?.[0]?.message?.content ?? "";
      }
    }

    if (jsonText) {
      const parsed = JSON.parse(jsonText);
      if (parsed.kind === "startTemp" && typeof parsed.fahrenheit === "number") {
        const f = clampFahrenheit(parsed.fahrenheit);
        const s = clampSeconds(typeof parsed.seconds === "number" ? parsed.seconds : 45);
        return {
          kind: "startTemp",
          fahrenheit: f,
          seconds: s,
          label: `${f}°F`,
          reason: typeof parsed.reason === "string" ? parsed.reason : `AI picked ${f}°F for ${s} seconds.`,
        };
      }
      if (parsed.kind === "advice" && typeof parsed.fahrenheit === "number") {
        const f = clampFahrenheit(parsed.fahrenheit);
        const s = clampSeconds(typeof parsed.seconds === "number" ? parsed.seconds : 45);
        return {
          kind: "advice",
          fahrenheit: f,
          seconds: s,
          label: `${f}°F`,
          message: typeof parsed.message === "string" ? parsed.message : `Try ${f}°F for ${s} seconds. Want to start it?`,
        };
      }
      if (parsed.kind === "status" || parsed.kind === "boost" || parsed.kind === "stop") {
        return { kind: parsed.kind };
      }
    }
  } catch {
    // Fall back silently to deterministic parser
  } finally {
    clearTimeout(timer);
  }
  return deterministic;
}

/**
 * Strips an optional PIN/passphrase from an utterance and reports whether it matched.
 */
export function checkPinInText(rawText, expectedPin) {
  const pin = String(expectedPin || "").trim().toLowerCase();
  if (!pin) return { matched: true, cleaned: rawText };
  const lower = String(rawText || "").toLowerCase();
  const escaped = pin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\b${escaped}\\b`, "i");
  if (re.test(lower)) {
    return {
      matched: true,
      cleaned: String(rawText).replace(re, " ").replace(/\b(pin|code|passphrase)\b/gi, " ").replace(/\s+/g, " ").trim(),
    };
  }
  // Also allow spaced digits ("4 2 0 9" matching "4209")
  const digitsOnly = lower.replace(/[^a-z0-9]/g, "");
  if (digitsOnly.includes(pin.replace(/[^a-z0-9]/g, ""))) {
    return { matched: true, cleaned: rawText };
  }
  return { matched: false, cleaned: rawText };
}
