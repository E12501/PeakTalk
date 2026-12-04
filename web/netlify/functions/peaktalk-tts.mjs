import { verifyState } from "./_lib/ntfyRemote.mjs";
import { pcmToWav } from "./_lib/wav.mjs";

const DEFAULT_TTS_VOICE = "Zubenelgenubi";
const DEFAULT_TTS_STYLE = "Say in a chill, laid back stoner dude voice";
const TTS_MODELS = ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];

const warmCache = new Map();

function getEnv(k) {
  try {
    const n = globalThis.Netlify?.env?.get?.(k);
    if (n !== undefined && n !== "") return n;
  } catch { /* ignore */ }
  return process.env[k] || "";
}

async function synthesizeGeminiTts({ text, apiKey, voiceName, style }) {
  const promptText = `${style}: ${text}`;
  const body = JSON.stringify({
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  for (const model of TTS_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4800);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body,
      });
      if (!res.ok) continue;
      const data = await res.json();
      const b64 = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (typeof b64 === "string" && b64.length > 0) {
        return pcmToWav(Buffer.from(b64, "base64"));
      }
    } catch {
      // Try fallback model
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export default async (req) => {
  const pairingCode = getEnv("PEAKTALK_PAIRING_CODE");
  const apiKey = getEnv("GEMINI_API_KEY");
  if (!pairingCode || !apiKey) {
    return new Response("TTS not configured", { status: 503 });
  }

  const reqUrl = new URL(req.url);
  const token = reqUrl.searchParams.get("t") || "";
  const payload = verifyState(pairingCode, token);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || !payload.text || Number(payload.exp || 0) < nowSec) {
    return new Response("Invalid or expired TTS token", { status: 403 });
  }

  const text = String(payload.text).trim().slice(0, 500);
  const voiceName = getEnv("GEMINI_TTS_VOICE") || DEFAULT_TTS_VOICE;
  const style = getEnv("GEMINI_TTS_STYLE") || DEFAULT_TTS_STYLE;
  const cacheKey = `${voiceName}|${style}|${text}`;

  let wav = warmCache.get(cacheKey);
  if (!wav) {
    wav = await synthesizeGeminiTts({ text, apiKey, voiceName, style });
    if (!wav) return new Response("Gemini TTS failed", { status: 502 });
    if (warmCache.size > 30) warmCache.clear();
    warmCache.set(cacheKey, wav);
  }

  return new Response(wav, {
    status: 200,
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(wav.length),
      "Cache-Control": "public, max-age=3600",
    },
  });
};
