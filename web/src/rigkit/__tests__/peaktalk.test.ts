import { describe, expect, it } from "vitest";
import {
  type RemoteReply,
  codeFromPairingText,
  commandTopic,
  formatCode,
  normalizeCode,
  pairingUrl,
  replyMessage,
  replyTopic,
  signCommand,
  signReply,
  verifyCommand,
  verifyReply,
} from "../../remote/remoteLink";
import { parseProfileShare, profileAppUrl, profileShareUrl } from "../../app/customProfiles";
import { SessionCoach } from "../../app/sessionHistory";
import { checkPinInText, interpretVoiceInput, parseVoiceCommand } from "../../../netlify/functions/_lib/dabMan.mjs";
import { signState, verifyState } from "../../../netlify/functions/_lib/ntfyRemote.mjs";
import { pcmToWav } from "../../../netlify/functions/_lib/wav.mjs";

describe("PeakTalk Remote link compatibility", () => {
  it("parses web URLs, legacy peaktalk: payloads, and raw codes", () => {
    expect(codeFromPairingText("https://example.com/?code=k3j9x2m4p7qnw5rth8dz")).toBe("k3j9x2m4p7qnw5rth8dz");
    expect(codeFromPairingText("https://example.com/rigs/?code=K3J9-X2M4-P7QN-W5RT-H8DZ#/remote")).toBe(
      "k3j9x2m4p7qnw5rth8dz",
    );
    expect(codeFromPairingText("https://example.com/#/remote?code=k3j9x2m4p7qnw5rth8dz")).toBe("k3j9x2m4p7qnw5rth8dz");
    expect(codeFromPairingText("peaktalk:k3j9x2m4p7qnw5rth8dz")).toBe("k3j9x2m4p7qnw5rth8dz");
    expect(codeFromPairingText("peaktalk://remote?code=k3j9x2m4p7qnw5rth8dz")).toBe("k3j9x2m4p7qnw5rth8dz");
    expect(codeFromPairingText("k3j9-x2m4-p7qn-w5rt-h8dz")).toBe("k3j9x2m4p7qnw5rth8dz");
    expect(codeFromPairingText("https://unrelated-site.com/menu")).toBe("");
    expect(formatCode("k3j9x2m4p7qnw5rth8dz")).toBe("k3j9-x2m4-p7qn-w5rt-h8dz");
    expect(pairingUrl("k3j9-x2m4-p7qn-w5rt-h8dz", "https://peaktalk.example/")).toBe(
      "https://peaktalk.example/?code=k3j9x2m4p7qnw5rth8dz",
    );
  });

  it("derives topics and verifies HMAC command & reply signatures", async () => {
    const code = "k3j9-x2m4-p7qn-w5rt-h8dz";
    const cTopic = await commandTopic(code);
    const rTopic = await replyTopic(code);
    expect(cTopic).toMatch(/^peaktalk-c-[0-9a-f]{32}$/);
    expect(rTopic).toMatch(/^peaktalk-r-[0-9a-f]{32}$/);
    expect(cTopic).toBe(await commandTopic(normalizeCode(code)));

    const sig = await signCommand(code, "status", 1700000000, "nonce-1");
    expect(await verifyCommand(code, { c: "status", t: 1700000000, n: "nonce-1", s: sig })).toBe(true);
    expect(await verifyCommand(code, { c: "boost", t: 1700000000, n: "nonce-1", s: sig })).toBe(false);

    const reply: RemoteReply = {
      cmd: "status",
      n: "nonce-1",
      ok: true,
      msg: "Ready.",
      battery: 82,
      bowl: 510,
      heating: true,
      state: "Active",
      rigConnected: true,
      activeProfile: "Balanced 🔥",
      target: 510,
      remaining: 32,
      profiles: [
        { id: "device:0", name: "High Flavor", fahrenheit: null, seconds: null, isCustom: false },
        { id: "custom:abc", name: "Rosín", fahrenheit: 495, seconds: 50, isCustom: true },
      ],
      t: 1700000001,
      s: "",
    };

    // Check UTF-8 byte lengths in replyMessage match Swift's `.utf8.count`
    const encodedMsg = replyMessage(reply);
    expect(encodedMsg).toContain("13:Balanced 🔥"); // 9 ASCII + 4-byte emoji = 13 UTF-8 bytes
    expect(encodedMsg).toContain("62:device:0|High Flavor|-1|-1|false~custom:abc|Rosín|495|50|true"); // 61 chars + 1 extra byte for í = 62 UTF-8 bytes

    reply.s = await signReply(code, reply);
    expect(await verifyReply(code, reply)).toBe(true);
    expect(await verifyReply(code, { ...reply, bowl: 520 })).toBe(false);
  });
});

describe("PeakTalk custom profile sharing & coach", () => {
  it("round-trips web and app share URLs and clamps values", () => {
    const p = { id: "id-1", name: "Night Cap", fahrenheit: 510, seconds: 55 };
    const webLink = profileShareUrl(p);
    const appLink = profileAppUrl(p);
    expect(parseProfileShare(webLink)).toMatchObject({ name: "Night Cap", fahrenheit: 510, seconds: 55 });
    expect(parseProfileShare(appLink)).toMatchObject({ name: "Night Cap", fahrenheit: 510, seconds: 55 });
  });

  it("produces live and completed coach insights", () => {
    expect(
      SessionCoach.liveInsight({ currentFahrenheit: 500, targetFahrenheit: 500, adjustmentCount: 0, isCoolingDown: false }),
    ).toBe("At target. Your temperature is looking steady.");
    expect(
      SessionCoach.liveInsight({ currentFahrenheit: 500, targetFahrenheit: 500, adjustmentCount: 0, isCoolingDown: true }),
    ).toContain("Cooling down");
  });

  it("parses voice commands, Dab Man concentrate advice, PINs, and stateless session tokens", () => {
    expect(parseVoiceCommand("heat to 505 for 50 seconds")).toMatchObject({
      kind: "startTemp",
      fahrenheit: 505,
      seconds: 50,
    });
    expect(parseVoiceCommand("start live rosin")).toMatchObject({
      kind: "startTemp",
      fahrenheit: 475,
      seconds: 55,
    });
    expect(parseVoiceCommand("what temp should i run for diamonds?")).toMatchObject({
      kind: "advice",
      fahrenheit: 535,
    });
    expect(
      parseVoiceCommand("start night cap", [{ id: "custom:1", name: "Night Cap", fahrenheit: 510, seconds: 55, isCustom: true }]),
    ).toMatchObject({ kind: "startProfile" });
    expect(parseVoiceCommand("boost it")).toEqual({ kind: "boost" });
    expect(parseVoiceCommand("kill it")).toEqual({ kind: "stop" });

    expect(checkPinInText("4209 start rosin", "4209")).toEqual({ matched: true, cleaned: "start rosin" });
    expect(checkPinInText("start rosin", "4209").matched).toBe(false);

    const token = signState("k3j9-x2m4-p7qn-w5rt-h8dz", { authed: true, pendingCmd: "startTemp:505:50" });
    expect(verifyState("k3j9-x2m4-p7qn-w5rt-h8dz", token)).toMatchObject({ authed: true, pendingCmd: "startTemp:505:50" });
    expect(verifyState("wrong-code", token)).toBeNull();

    // Open-ended explanations/comparisons fall through to Gemini chat when key is present
    expect(parseVoiceCommand("what is the difference between rosin and live resin?")).toEqual({ kind: "help" });
    expect(parseVoiceCommand("how do I clean my Peak Pro chamber?")).toEqual({ kind: "help" });
  });

  it("handles Gemini chat JSON replies in interpretVoiceInput", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ kind: "chat", reply: "Swab it warm with iso, man." }) }] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    try {
      const res = await interpretVoiceInput(
        "how do I clean my chamber?",
        [],
        { GEMINI_API_KEY: "test-key" },
        { history: [{ u: "yo", a: "Hello, Dab Man here." }] },
      );
      expect(res).toEqual({ kind: "chat", reply: "Swab it warm with iso, man." });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("wraps 24kHz Gemini PCM audio in a valid 44-byte WAV header", () => {
    const pcm = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const wav = pcmToWav(pcm);
    expect(wav.length).toBe(50);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.subarray(8, 16).toString("ascii")).toBe("WAVEfmt ");
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.subarray(36, 40).toString("ascii")).toBe("data");
    expect(wav.readUInt32LE(40)).toBe(6);
  });
});
