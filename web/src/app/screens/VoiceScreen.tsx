import { useEffect, useRef, useState } from "react";
import { Lorax, activeProfileOf, isHeating, secondsRemaining } from "../../rigkit";
import { parseVoiceCommand } from "../../../netlify/functions/_lib/sommelier.mjs";
import { remoteClient, useRemoteClient } from "../../remote/remoteClient";
import { formatCode, type RemoteProfile } from "../../remote/remoteLink";
import { useRemoteHost } from "../../remote/remoteHost";
import { useCustomProfiles } from "../customProfiles";
import { formatTemp, useSettings } from "../settings";
import { store, useRigs } from "../store";
import { Deck, MicIcon, Page, Row, SectionLabel, SparklesIcon, Toggle, TopNav } from "../ui";

interface ChatMsg {
  id: string;
  role: "user" | "ai";
  text: string;
}

interface PendingAction {
  label: string;
  run: () => Promise<string>;
}

type SpeechRecCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognition(): SpeechRecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor; webkitSpeechRecognition?: SpeechRecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceScreen() {
  const snap = useRigs();
  const s = useSettings();
  const client = useRemoteClient();
  const host = useRemoteHost();
  const customList = useCustomProfiles();

  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [confirmFirst, setConfirmFirst] = useState(true);
  const [readyAlerts, setReadyAlerts] = useState(true);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "ai",
      text: "Hey! Ask me for a concentrate temp ('what temp for live rosin?'), say 'start 505 for 50s', or check battery & status.",
    },
  ]);

  const announcedReadyRef = useRef(false);
  const recRef = useRef<InstanceType<SpeechRecCtor> | null>(null);
  const speechAvailable = Boolean(getSpeechRecognition());

  const speak = (text: string) => {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.03;
      window.speechSynthesis.speak(u);
    } catch { /* ignore */ }
  };

  const addAi = (text: string) => {
    setMessages((prev) => [...prev.slice(-24), { id: `${Date.now()}-${Math.random()}`, role: "ai", text }]);
    speak(text);
  };

  // Live "Ready" audio alert for local or simulator rig
  useEffect(() => {
    const state = snap.peakPro?.state;
    if (!readyAlerts || !state) {
      announcedReadyRef.current = false;
      return;
    }
    if (!isHeating(state)) {
      announcedReadyRef.current = false;
      return;
    }
    if (state.operatingState === Lorax.OperatingState.active && !announcedReadyRef.current) {
      announcedReadyRef.current = true;
      const target = state.commandedFahrenheit ?? activeProfileOf(state).fahrenheit;
      const rem = secondsRemaining(state);
      const tStr = target !== undefined ? `${formatTemp(target, s.units)}°${s.units}` : "target";
      const rStr = rem !== undefined ? ` ${Math.round(rem)} seconds left.` : "";
      addAi(`Peak Pro reached ${tStr}! Ready to hit.${rStr}`);
    }
  }, [snap.peakPro?.state.operatingState, readyAlerts]);

  const availableProfiles = (): RemoteProfile[] => {
    if (snap.peakPro) {
      const dev = store.visibleProfiles().map((p) => ({
        id: `device:${p.slot}`,
        name: p.name || `Profile ${p.slot + 1}`,
        fahrenheit: p.fahrenheit !== undefined ? Math.round(p.fahrenheit) : null,
        seconds: p.seconds !== undefined ? Math.round(p.seconds) : null,
        isCustom: false,
      }));
      const cust = customList.map((c) => ({
        id: `custom:${c.id}`,
        name: c.name,
        fahrenheit: Math.round(c.fahrenheit),
        seconds: Math.round(c.seconds),
        isCustom: true,
      }));
      return [...dev, ...cust];
    }
    return client.reply?.profiles ?? [];
  };

  const hasTargetRig = Boolean(snap.peakPro?.state.connected || (client.code && client.reply?.rigConnected));

  const executeStatus = async (): Promise<string> => {
    if (snap.peakPro) {
      const st = snap.peakPro.state;
      const temp = st.temperatureFahrenheit !== undefined ? `${formatTemp(st.temperatureFahrenheit, s.units)}°${s.units}` : "—";
      const bat = st.batteryPercent !== undefined ? ` Battery ${st.batteryPercent}%.` : "";
      if (isHeating(st)) {
        const rem = secondsRemaining(st);
        return `Peak Pro is ${Lorax.operatingStateName(st.operatingState).toLowerCase()} at ${temp}.${rem !== undefined ? ` ${Math.round(rem)}s left.` : ""}${bat}`;
      }
      return `Peak Pro is ready at ${temp}.${bat}`;
    }
    if (client.code) {
      await remoteClient.send("status");
      const r = remoteClient.getSnapshot().reply;
      if (!r) return "Checking remote host…";
      return r.rigConnected
        ? `Remote rig is ${r.state.toLowerCase()} at ${r.bowl ?? "—"}°F. Battery ${r.battery ?? "?"}%.`
        : "Remote host answered, but Peak Pro isn't connected.";
    }
    return "No Peak Pro connected. Connect via Bluetooth, Remote, or tap Simulator below.";
  };

  const handleUtterance = async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setMessages((prev) => [...prev.slice(-24), { id: `${Date.now()}-u`, role: "user", text }]);

    const intent = parseVoiceCommand(text, availableProfiles());

    if (pending) {
      if (intent.kind === "confirm") {
        const act = pending;
        setPending(null);
        try {
          const msg = await act.run();
          addAi(msg);
        } catch (e) {
          addAi(e instanceof Error ? e.message : "Could not run command.");
        }
        return;
      }
      if (intent.kind === "cancel") {
        setPending(null);
        addAi("Cancelled. What else would you like?");
        return;
      }
    }

    const startWithConfirm = async (label: string, reason: string, run: () => Promise<string>) => {
      if (!hasTargetRig) {
        addAi(`${reason} Connect a Peak Pro (or start the Simulator) first to run it.`);
        return;
      }
      if (confirmFirst) {
        setPending({ label, run });
        addAi(`${reason} Say 'confirm' or tap Confirm to start heating.`);
      } else {
        try {
          addAi(await run());
        } catch (e) {
          addAi(e instanceof Error ? e.message : "Failed to start.");
        }
      }
    };

    switch (intent.kind) {
      case "status":
        addAi(await executeStatus());
        break;
      case "boost":
        if (snap.peakPro) {
          await store.boost();
          addAi("Boosting.");
        } else if (client.code) {
          await remoteClient.send("boost");
          addAi("Sent boost to remote host.");
        } else {
          addAi("Connect a Peak Pro first.");
        }
        break;
      case "stop":
        setPending(null);
        if (snap.peakPro) {
          await store.stopSession();
          addAi("Stopped.");
        } else if (client.code) {
          await remoteClient.send("stop");
          addAi("Sent stop to remote host.");
        } else {
          addAi("Nothing is heating.");
        }
        break;
      case "stealth":
      case "lantern": {
        const cmd = `${intent.kind}:${intent.on ? "on" : "off"}`;
        if (snap.peakPro) {
          if (intent.kind === "stealth") await store.run("Stealth", () => snap.peakPro!.device.setStealthMode(intent.on));
          else await store.run("Lantern", () => snap.peakPro!.device.setLantern(intent.on));
          addAi(`${intent.kind === "stealth" ? "Stealth mode" : "Lantern"} is ${intent.on ? "on" : "off"}.`);
        } else if (client.code) {
          await remoteClient.send(cmd);
          addAi(`Sent ${cmd}.`);
        } else {
          addAi("Connect a Peak Pro first.");
        }
        break;
      }
      case "startProfile":
        await startWithConfirm(intent.profile.name, intent.reason ?? `Start ${intent.profile.name}.`, async () => {
          if (snap.peakPro) return store.startRemoteProfile(intent.profile.id);
          await remoteClient.send(`start:${intent.profile.id}`);
          return `Sent start ${intent.profile.name} to host.`;
        });
        break;
      case "startTemp":
        await startWithConfirm(intent.label, intent.reason, async () => {
          if (snap.peakPro) return store.startRemoteTemp(intent.fahrenheit, intent.seconds);
          await remoteClient.send(`startTemp:${intent.fahrenheit}:${intent.seconds}`);
          return `Sent ${intent.fahrenheit}°F for ${intent.seconds}s to host.`;
        });
        break;
      case "advice": {
        const runAdvice = async () => {
          if (snap.peakPro) return store.startRemoteTemp(intent.fahrenheit, intent.seconds);
          await remoteClient.send(`startTemp:${intent.fahrenheit}:${intent.seconds}`);
          return `Sent ${intent.fahrenheit}°F for ${intent.seconds}s to host.`;
        };
        if (hasTargetRig) setPending({ label: intent.label, run: runAdvice });
        addAi(intent.message);
        break;
      }
      default:
        addAi("Try saying 'start live rosin', 'heat to 505 for 50 seconds', 'check battery', 'boost', or 'stop'.");
    }
  };

  const toggleMic = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognition();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? "";
      setListening(false);
      if (transcript) void handleUtterance(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-site.netlify.app";
  const callWebhook = `${origin}/.netlify/functions/peaktalk-call`;
  const smsWebhook = `${origin}/.netlify/functions/peaktalk-sms`;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch { /* ignore */ }
  };

  return (
    <>
      <TopNav title="Voice & Glasses" subtitle="Hands-free Sommelier & Phone Line" backTo="/" />
      <Page>
        {/* Status / Rig target */}
        <Deck className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[15px] font-bold text-ink flex items-center gap-2">
              <span className="text-[var(--ember)]"><SparklesIcon size={17} /></span>
              {snap.peakPro
                ? `Connected: ${snap.peakPro.state.name ?? "Peak Pro"}${snap.mock ? " (Sim)" : ""}`
                : client.code
                  ? "Connected to Remote Host"
                  : "No rig connected"}
            </div>
            <div className="text-[12px] text-ink-2 mt-0.5">
              $0 in-browser voice mode works over Bluetooth or Meta glasses mic.
            </div>
          </div>
          {!snap.peakPro && !client.code && (
            <button
              type="button"
              onClick={() => void store.startMock(false)}
              className="raised pressable px-3.5 py-1.5 rounded-full text-[13px] font-semibold text-[var(--ember)] cursor-pointer shrink-0"
            >
              Start Sim
            </button>
          )}
        </Deck>

        {/* Interactive Voice & Sommelier Console */}
        <Deck className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl px-3.5 py-2.5 text-[14px] leading-snug max-w-[90%] ${
                  m.role === "user"
                    ? "self-end text-[#1b2029] font-semibold"
                    : "self-start raised text-ink"
                }`}
                style={m.role === "user" ? { background: "var(--ember)" } : undefined}
              >
                {m.text}
              </div>
            ))}
          </div>

          {pending && (
            <div className="raised rounded-2xl p-3 flex items-center justify-between gap-2 border border-[var(--ember)]/40">
              <span className="text-[13px] font-semibold text-ink">Confirm: {pending.label}?</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleUtterance("cancel")}
                  className="px-3 py-1.5 rounded-full text-[13px] text-ink-2 bg-white/5 border-0 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleUtterance("confirm")}
                  className="px-3.5 py-1.5 rounded-full text-[13px] font-semibold text-[#1b2029] border-0 cursor-pointer"
                  style={{ background: "var(--ember)" }}
                >
                  Confirm
                </button>
              </div>
            </div>
          )}

          {/* Quick Sommelier / Command Chips */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[
              "Start live rosin",
              "Heat 505 for 50s",
              "What temp for diamonds?",
              "Battery & temp",
              "Boost",
              "Stop",
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void handleUtterance(chip)}
                className="raised pressable shrink-0 px-3 py-1.5 rounded-full text-[12px] font-semibold text-ink cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Input + Mic */}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const val = input;
              setInput("");
              void handleUtterance(val);
            }}
          >
            <input
              type="text"
              placeholder="Ask Sommelier or say a command…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="raised flex-1 min-w-0 rounded-xl px-3.5 py-2.5 text-[14px] text-ink bg-[#2c3340]"
            />
            {speechAvailable && (
              <button
                type="button"
                aria-label={listening ? "Stop listening" : "Speak command"}
                onClick={toggleMic}
                className="pressable w-11 h-11 rounded-xl flex items-center justify-center border-0 cursor-pointer shrink-0"
                style={{
                  background: listening ? "#ef4444" : "var(--ember)",
                  color: listening ? "#ffffff" : "#1b2029",
                }}
              >
                <MicIcon />
              </button>
            )}
          </form>
        </Deck>

        {/* Voice Options */}
        <Deck className="py-1">
          <Row title="Speak replies out loud" detail="Reads responses through glasses / speaker">
            <Toggle label="Speak replies" on={speakReplies} onChange={setSpeakReplies} />
          </Row>
          <Row title="Confirm before heating" detail="Repeats temp and waits for 'confirm'">
            <Toggle label="Confirm before heating" on={confirmFirst} onChange={setConfirmFirst} />
          </Row>
          <Row title="Live 'Ready' voice alert" detail="Announces when chamber reaches temperature" last>
            <Toggle label="Ready alert" on={readyAlerts} onChange={setReadyAlerts} />
          </Row>
        </Deck>

        {/* Cheapest Phone Line Setup ("Hey Meta, call PeakTalk") */}
        <SectionLabel>Meta Glasses Phone Line (~$1/mo)</SectionLabel>
        <Deck className="flex flex-col gap-3">
          <p className="text-[13px] text-ink-2 leading-relaxed">
            Want to say <strong className="text-ink">&ldquo;Hey Meta, call PeakTalk&rdquo;</strong> or{" "}
            <strong className="text-ink">&ldquo;Hey Meta, text PeakTalk&rdquo;</strong>? This site includes free Netlify serverless webhooks that connect a cheap Twilio number (~$1.15/mo) straight to your iPhone&apos;s Remote Host.
          </p>

          <CopyField
            label="Voice Call Webhook (POST)"
            value={callWebhook}
            copied={copiedKey === "call"}
            onCopy={() => void copyText("call", callWebhook)}
          />
          <CopyField
            label="Text / SMS Webhook (POST)"
            value={smsWebhook}
            copied={copiedKey === "sms"}
            onCopy={() => void copyText("sms", smsWebhook)}
          />
          <CopyField
            label="PEAKTALK_PAIRING_CODE (from Host)"
            value={formatCode(host.code)}
            copied={copiedKey === "code"}
            onCopy={() => void copyText("code", host.code)}
          />

          <div className="raised rounded-2xl p-3.5 text-[12px] text-ink-2 leading-relaxed flex flex-col gap-1.5">
            <div className="font-bold text-ink">Netlify Environment Variables to add:</div>
            <div>• <code>PEAKTALK_PAIRING_CODE</code> — your iPhone Host pairing code</div>
            <div>• <code>ALLOWED_CALLERS</code> — your phone number (e.g. <code>+15551234567</code>)</div>
            <div>• <code>VOICE_PIN</code> — secret PIN/word to unlock heating</div>
            <div>• <code>GUEST_PIN</code> <em>(optional)</em> — temporary friend pass PIN</div>
            <div>• <code>GEMINI_API_KEY</code> or <code>GROQ_API_KEY</code> <em>(optional free key for open-ended AI chat)</em></div>
          </div>
        </Deck>
      </Page>
    </>
  );
}

function CopyField({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[12px] font-medium text-ink-2">{label}</span>
      <div className="raised rounded-xl px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-[12px] font-mono text-ink truncate">{value}</span>
        <button
          type="button"
          onClick={onCopy}
          className="text-[12px] font-bold text-[var(--ember)] bg-transparent border-0 cursor-pointer shrink-0"
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
    </div>
  );
}
