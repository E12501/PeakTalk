import { useEffect, useState } from "react";
import { type RemoteProfile, codeFromPairingText, formatCode, pairingUrl } from "../../remote/remoteLink";
import { remoteClient, useRemoteClient } from "../../remote/remoteClient";
import { remoteHost, useRemoteHost } from "../../remote/remoteHost";
import { formatTemp, useSettings } from "../settings";
import { useRigs } from "../store";
import { BoltIcon, Deck, FlameIcon, MicIcon, Modal, Page, QRCodeCard, RefreshIcon, ShareIcon, StopIcon, Toggle, TopNav } from "../ui";

export function RemoteScreen({ initialMode }: { initialMode?: "host" | "client" }) {
  const client = useRemoteClient();
  const [mode, setMode] = useState<"host" | "client">(initialMode ?? (client.code ? "client" : "client"));

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);

  return (
    <>
      <TopNav
        title="Remote"
        backTo="/"
        right={
          <a
            href="#/voice"
            aria-label="Voice & Meta Glasses"
            className="raised pressable w-10 h-10 rounded-full flex items-center justify-center text-ink no-underline"
          >
            <MicIcon />
          </a>
        }
      />
      <Page>
        <div className="raised rounded-xl p-1 grid grid-cols-2 gap-1">
          {(["host", "client"] as const).map((m) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="py-2 rounded-lg text-[14px] font-semibold border-0 cursor-pointer transition-colors"
                style={{
                  background: active ? "var(--surface)" : "transparent",
                  color: active ? "var(--ink)" : "var(--ink-2)",
                }}
              >
                {m === "host" ? "Host" : "Remote control"}
              </button>
            );
          })}
        </div>

        {mode === "host" ? <RemoteHostPanel /> : <RemoteClientPanel />}
      </Page>
    </>
  );
}

function RemoteHostPanel() {
  const host = useRemoteHost();
  const snap = useRigs();
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showUrlEdit, setShowUrlEdit] = useState(false);

  useEffect(() => {
    if (!host.listening) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [host.listening]);

  const remainingText = () => {
    if (!host.expiresAt) return "";
    const secs = Math.max(0, Math.floor((host.expiresAt - now) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const url = pairingUrl(host.code, host.webBaseUrl);

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "PeakTalk Remote",
          text: `Open this link to control my Peak Pro, or enter pairing code: ${host.code}`,
          url,
        });
        return;
      } catch { /* fallback */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  return (
    <>
      <Deck className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[16px] font-medium text-ink">Accept remote commands</span>
          <Toggle
            label="Accept remote commands"
            on={host.listening}
            onChange={(on) => (on ? remoteHost.start() : remoteHost.stop())}
          />
        </div>
        <p className="text-[13px] text-ink-2 leading-relaxed">
          {host.listening
            ? host.streamOpen
              ? "Listening. Keep this PeakTalk tab open and connected to your Peak Pro."
              : "Connecting to the relay…"
            : "Off. Turns off automatically after 2 hours or when this tab closes."}
        </p>
        {host.listening && host.expiresAt && (
          <div className="text-[13px] font-medium text-[var(--ember)] tnum">
            Turns off in {remainingText()}
          </div>
        )}
        <div className="flex items-center gap-4 pt-1">
          <StatusBadge label="Relay" ready={host.streamOpen} />
          <StatusBadge label="Peak Pro" ready={Boolean(snap.peakPro?.state.connected)} />
        </div>
      </Deck>

      <Deck className="flex flex-col gap-3">
        <div className="text-[13px] font-medium text-ink-2">Pairing code</div>
        <div className="font-mono text-[20px] font-semibold text-ink select-all tracking-wide">
          {formatCode(host.code)}
        </div>
        <QRCodeCard payload={url} size={184} />
        <div className="flex items-center justify-between text-[13px]">
          <button
            type="button"
            onClick={() => void share()}
            className="flex items-center gap-1.5 text-[var(--ember)] font-semibold bg-transparent border-0 cursor-pointer"
          >
            <ShareIcon size={15} />
            {copied ? "Copied link!" : "Share link"}
          </button>
          <button
            type="button"
            onClick={() => remoteHost.newCode()}
            className="text-ink-2 font-medium bg-transparent border-0 cursor-pointer"
          >
            New code
          </button>
        </div>
        <p className="text-[12px] text-ink-2 leading-relaxed">
          Friends without the app can scan this QR code with their phone camera to open PeakTalk in their browser and connect automatically.
        </p>

        <button
          type="button"
          onClick={() => setShowUrlEdit((v) => !v)}
          className="text-left text-[12px] text-ink-2 underline bg-transparent border-0 p-0 cursor-pointer"
        >
          {showUrlEdit ? "Hide QR link URL" : "Customize QR link URL"}
        </button>
        {showUrlEdit && (
          <input
            type="url"
            value={host.webBaseUrl}
            onChange={(e) => remoteHost.setWebBaseUrl(e.target.value)}
            placeholder="https://your-site.example/"
            className="raised w-full rounded-xl px-3 py-2 text-[12px] font-mono text-ink bg-[#2c3340]"
          />
        )}
      </Deck>

      <Deck className="flex flex-col gap-2">
        <div className="text-[13px] font-medium text-ink-2">Activity</div>
        {host.log.length === 0 ? (
          <div className="text-[13px] text-ink-2">Nothing yet.</div>
        ) : (
          <div className="flex flex-col gap-1">
            {host.log.slice(0, 10).map((line, i) => (
              <div key={i} className="text-[13px] text-ink tnum">{line}</div>
            ))}
          </div>
        )}
      </Deck>
    </>
  );
}

function RemoteClientPanel() {
  const client = useRemoteClient();
  const s = useSettings();
  const [codeText, setCodeText] = useState(() => (client.code ? formatCode(client.code) : ""));
  const [paired, setPaired] = useState(() => Boolean(client.code));
  const [pending, setPending] = useState<{ cmd: string; name: string } | null>(null);

  useEffect(() => {
    if (client.code) {
      setCodeText(formatCode(client.code));
      setPaired(true);
      void remoteClient.open();
    }
    return () => remoteClient.close();
  }, [client.code]);

  const connect = (input: string) => {
    const clean = codeFromPairingText(input);
    if (!clean) return;
    setCodeText(formatCode(clean));
    remoteClient.setCode(clean);
    setPaired(true);
  };

  const reply = client.reply;
  const hostReachable = client.lastReplyAt !== null && Date.now() - client.lastReplyAt < 35_000;
  const controlsEnabled = client.streamOpen && hostReachable && reply?.rigConnected === true && !client.waiting;

  if (!paired) {
    return (
      <Deck className="flex flex-col gap-4">
        <div>
          <h2 className="text-[20px] font-bold text-ink">Pair a host</h2>
          <p className="text-[13px] text-ink-2 mt-1 leading-relaxed">
            Scan the host&apos;s QR code with your phone&apos;s Camera app to connect automatically, or paste the pairing code / link below.
          </p>
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            connect(codeText);
          }}
        >
          <input
            type="text"
            placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
            value={codeText}
            onChange={(e) => setCodeText(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="raised flex-1 min-w-0 rounded-xl px-3.5 py-2.5 text-[15px] font-mono text-ink bg-[#2c3340]"
          />
          <button
            type="submit"
            disabled={!codeFromPairingText(codeText)}
            className="pressable px-4 py-2.5 rounded-xl text-[15px] font-semibold text-[#1b2029] border-0 cursor-pointer shrink-0"
            style={{ background: "var(--ember)" }}
          >
            Connect
          </button>
        </form>
      </Deck>
    );
  }

  return (
    <>
      <div
        className="rounded-[30px] p-4 flex flex-col gap-4 border border-white/10 shadow-2xl"
        style={{ background: "linear-gradient(145deg, #262629, #0e0e11)" }}
      >
        {/* Status Bar */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3">
            <Dot label="Relay" ready={client.streamOpen} />
            <Dot label="Host" ready={hostReachable} />
            <Dot label="Rig" ready={reply?.rigConnected === true} />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Refresh status"
              disabled={client.waiting}
              onClick={() => void remoteClient.send("status")}
              className="text-ink-2 hover:text-ink bg-transparent border-0 cursor-pointer disabled:opacity-40"
            >
              <RefreshIcon size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                remoteClient.setCode("");
                setCodeText("");
                setPaired(false);
              }}
              className="text-[12px] font-semibold text-[var(--ember)] bg-transparent border-0 cursor-pointer"
            >
              Pair another
            </button>
          </div>
        </div>

        {/* Retro Green Readout */}
        <div
          className="rounded-[18px] p-4 flex flex-col items-center gap-2 border"
          style={{
            background: "rgb(9, 26, 14)",
            borderColor: "rgba(34, 197, 94, 0.25)",
            color: "rgb(189, 255, 184)",
          }}
        >
          <div className="w-full flex items-center justify-between text-[12px] font-semibold">
            <span className="flex items-center gap-1.5">
              {reply?.heating ? <FlameIcon size={14} /> : <span className="w-2 h-2 rounded-full bg-emerald-400" />}
              {reply?.state ?? "Connecting"}
            </span>
            {reply?.battery !== null && reply?.battery !== undefined && (
              <span className="tnum">{reply.battery}%</span>
            )}
          </div>

          <div className="rounded-face text-[56px] font-bold leading-none tnum py-1">
            {reply?.bowl !== null && reply?.bowl !== undefined ? `${formatTemp(reply.bowl, s.units)}°${s.units}` : `—°${s.units}`}
          </div>

          <div className="w-full flex items-center justify-between text-[11px] font-bold tracking-[0.08em]">
            <span className="truncate">
              {reply?.activeProfile ? `PROFILE  ${reply.activeProfile}` : "WAITING FOR RIG"}
            </span>
            {reply?.heating && reply.remaining !== null && reply.remaining !== undefined && (
              <span className="tnum">{reply.remaining}s</span>
            )}
          </div>
        </div>

        {/* Heat Profiles */}
        <div className="flex flex-col gap-2.5">
          <div className="text-[11px] font-bold tracking-[0.14em] text-ink-2">HEAT PROFILES</div>
          <div className="grid grid-cols-2 gap-2.5">
            {(reply?.profiles ?? []).map((p: RemoteProfile) => (
              <button
                key={p.id}
                type="button"
                disabled={!controlsEnabled || reply?.heating === true}
                onClick={() => setPending({ cmd: `start:${p.id}`, name: p.name })}
                className="pressable min-h-[68px] rounded-[18px] px-3 py-2 flex flex-col items-center justify-center gap-1 text-white border border-white/15 cursor-pointer disabled:opacity-40"
                style={{
                  background: "linear-gradient(180deg, rgba(139,92,246,0.72), rgba(139,92,246,0.3))",
                }}
              >
                <span className="text-[13px] font-semibold truncate max-w-full">{p.name}</span>
                {p.fahrenheit !== null && p.fahrenheit !== undefined && (
                  <span className="text-[12px] text-white/75 tnum">
                    {formatTemp(p.fahrenheit, s.units)}°{s.units}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Boost / Stop */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!controlsEnabled || reply?.heating !== true}
            onClick={() => void remoteClient.send("boost")}
            className="pressable h-[74px] rounded-[18px] flex flex-col items-center justify-center gap-1 text-white border border-white/15 cursor-pointer disabled:opacity-40"
            style={{
              background: "linear-gradient(180deg, rgba(249,115,22,0.72), rgba(249,115,22,0.3))",
            }}
          >
            <BoltIcon size={20} />
            <span className="text-[12px] font-bold tracking-wider">BOOST</span>
          </button>

          <button
            type="button"
            disabled={!client.code}
            onClick={() => void remoteClient.send("stop")}
            className="pressable h-[74px] rounded-[18px] flex flex-col items-center justify-center gap-1 text-white border border-white/15 cursor-pointer disabled:opacity-40"
            style={{
              background: "linear-gradient(180deg, rgba(239,68,68,0.72), rgba(239,68,68,0.3))",
            }}
          >
            <StopIcon />
            <span className="text-[12px] font-bold tracking-wider">STOP</span>
          </button>
        </div>

        <p className="text-[13px] text-ink-2 text-center m-0">{client.status}</p>
      </div>

      {pending && (
        <Modal title={`Start ${pending.name}?`} onClose={() => setPending(null)}>
          <div className="flex flex-col gap-3">
            <p className="text-[14px] text-ink-2">
              Start {pending.name} on the host&apos;s Peak Pro?
            </p>
            <button
              type="button"
              onClick={() => {
                const cmd = pending.cmd;
                setPending(null);
                void remoteClient.send(cmd);
              }}
              className="pressable w-full rounded-full py-3 text-[15px] font-semibold text-[#1b2029] border-0 cursor-pointer"
              style={{ background: "var(--ember)" }}
            >
              Start {pending.name}
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="raised pressable w-full rounded-full py-3 text-[15px] font-medium text-ink cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function StatusBadge({ label, ready }: { label: string; ready: boolean }) {
  return (
    <span className={`text-[13px] font-medium flex items-center gap-1.5 ${ready ? "text-emerald-400" : "text-ink-2"}`}>
      <span className={`w-2 h-2 rounded-full ${ready ? "bg-emerald-400" : "bg-ink-2/40"}`} />
      {label}
    </span>
  );
}

function Dot({ label, ready }: { label: string; ready: boolean }) {
  return (
    <span className="text-[11px] font-medium text-ink-2 flex items-center gap-1.5">
      <span className={`w-2 h-2 rounded-full ${ready ? "bg-emerald-400" : "bg-zinc-500"}`} />
      {label}
    </span>
  );
}
