import { useEffect, useRef, useState } from "react";
import { Lorax, type Profile, activeProfileOf, isHeating, secondsRemaining } from "../../rigkit";
import {
  type CustomProfile,
  MAX_SAFE_FAHRENHEIT,
  customProfiles,
  profileAppUrl,
  profileShareUrl,
  useCustomProfiles,
} from "../customProfiles";
import { navigate } from "../router";
import { SessionCoach } from "../sessionHistory";
import { formatTemp, useSettings } from "../settings";
import { store, useRigs } from "../store";
import { heatColor } from "../theme";
import {
  BoltIcon,
  BulbIcon,
  ClockHistoryIcon,
  Deck,
  EllipsisIcon,
  EyeSlashIcon,
  FlameIcon,
  GearIcon,
  HeatCurveChart,
  IconButton,
  MicIcon,
  Modal,
  Page,
  PlusIcon,
  QRCodeCard,
  RadioWavesIcon,
  RefreshIcon,
  SessionCoachCard,
  ShareIcon,
  SlidersIcon,
  SparklesIcon,
  Stepper,
  StopIcon,
  Toggle,
  TopNav,
} from "../ui";

const isIOS = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

function cleaningKey(serial?: string, name?: string) {
  return `peakPro.cleaningBaseline.${serial ?? name ?? "Peak Pro"}`;
}

export function SessionScreen({ toast }: { toast?: string | null }) {
  const snap = useRigs();
  const slot = snap.peakPro;
  const tapCount = useRef(0);
  const tapReset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const handleTitleTap = () => {
    tapCount.current += 1;
    if (tapReset.current) clearTimeout(tapReset.current);
    tapReset.current = setTimeout(() => { tapCount.current = 0; }, 1800);
    if (tapCount.current >= 5) {
      tapCount.current = 0;
      if (snap.mock) void store.stopMock();
      else void store.startMock(false);
    }
  };

  return (
    <>
      <TopNav
        title="PeakTalk"
        onTitleTap={handleTitleTap}
        left={
          <>
            <IconButton label="Remote" href="#/remote"><RadioWavesIcon /></IconButton>
            <IconButton label="Voice & Glasses" href="#/voice"><MicIcon /></IconButton>
          </>
        }
        right={
          <>
            <IconButton label="Session history" href="#/history"><ClockHistoryIcon /></IconButton>
            <IconButton label="Settings" href="#/settings"><GearIcon /></IconButton>
          </>
        }
      />
      <Page>
        {toast && (
          <div className="raised rounded-2xl px-4 py-3 text-[13px] font-semibold text-[var(--ember)]">
            {toast}
          </div>
        )}

        {snap.mock && (
          <div className="raised rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-ink-2">Simulated Peak Pro</span>
            <button
              type="button"
              onClick={() => void store.stopMock()}
              className="text-[13px] font-bold text-[var(--ember)] bg-transparent border-0 cursor-pointer"
            >
              Exit Simulator
            </button>
          </div>
        )}

        {slot ? <PeakProDeck /> : <ConnectDeck />}
      </Page>
    </>
  );
}

function ConnectDeck() {
  const snap = useRigs();
  const ios = isIOS();

  return (
    <>
      <Deck>
        <div className="flex flex-col gap-3">
          <h2 className="text-[22px] font-bold text-ink">Connect your Peak Pro</h2>

          {snap.bluetoothAvailable ? (
            <>
              <p className="text-[15px] text-ink-2 leading-relaxed">
                Wake your Peak Pro (or put it in pairing mode) and keep it nearby. Close the PeakTalk desktop/phone app and the official Puffco app first — the rig only accepts one Bluetooth connection at a time.
              </p>
              <button
                type="button"
                disabled={snap.connecting}
                onClick={() => void store.connect(false)}
                className="pressable mt-1 w-full rounded-full py-3.5 px-5 text-[16px] font-semibold text-[#1b2029] flex items-center justify-center gap-2 border-0 cursor-pointer"
                style={{ background: "var(--ember)" }}
              >
                <FlameIcon />
                {snap.connecting ? "Connecting…" : "Connect Peak Pro"}
              </button>
              <p className="text-[12px] text-ink-2 leading-relaxed">
                Pick your Peak Pro from the browser popup (all nearby Bluetooth devices are shown so custom names and pairing mode still appear).
              </p>
            </>
          ) : (
            <div className="raised rounded-2xl p-4 flex flex-col gap-2">
              <div className="text-[15px] font-bold text-ink">
                {ios ? "Want direct Bluetooth on iPhone?" : "This browser can't reach Bluetooth"}
              </div>
              <p className="text-[13px] text-ink-2 leading-relaxed">
                {ios
                  ? "Safari on iPhone doesn't support Web Bluetooth. To connect directly to your own Peak Pro, open this link in Bluefy, Path Browser, or LabLink."
                  : "Use Chrome, Edge, or Brave for direct Bluetooth connections."}
              </p>
            </div>
          )}

          {snap.error && <p className="text-[13px] font-semibold text-red-400">{snap.error}</p>}
        </div>
      </Deck>

      <Deck>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[17px] font-bold text-ink">
            <span className="text-[var(--ember)]"><RadioWavesIcon /></span>
            PeakTalk Remote
          </div>
          <p className="text-[14px] text-ink-2 leading-relaxed">
            Controlling a friend's Peak Pro? Remote Control works right here in {ios ? "iPhone Safari" : "any browser"} — just enter or scan their pairing code.
          </p>
          <a
            href="#/remote"
            className="raised pressable w-full rounded-full py-3 px-5 text-[15px] font-semibold text-ink no-underline flex items-center justify-center gap-2"
          >
            Open Remote Control
          </a>
        </div>
      </Deck>

      <Deck>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[16px] font-bold text-ink">Try without hardware</div>
            <div className="text-[13px] text-ink-2 mt-0.5">Preview PeakTalk with a live Peak Pro simulator.</div>
          </div>
          <button
            type="button"
            onClick={() => void store.startMock(false)}
            className="raised pressable px-4 py-2 rounded-full text-[14px] font-semibold text-[var(--ember)] shrink-0 cursor-pointer"
          >
            Simulator
          </button>
        </div>
      </Deck>
    </>
  );
}

function PeakProDeck() {
  const snap = useRigs();
  const s = useSettings();
  const customList = useCustomProfiles();
  const slot = snap.peakPro!;
  const { state, device, history, sessionBoostCount } = slot;

  const [menuOpen, setMenuOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<{ profile: CustomProfile | null } | null>(null);
  const [sharingProfile, setSharingProfile] = useState<CustomProfile | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [cleaningBaseline, setCleaningBaseline] = useState<number | null>(null);

  const heating = isHeating(state);
  const atTemp = state.operatingState === Lorax.OperatingState.active;
  const remaining = secondsRemaining(state);
  const visibleProfiles = store.visibleProfiles();
  const activeDeviceProfile = activeProfileOf(state);
  const activeCustom = snap.selectedCustom ?? snap.activeCustom;
  const targetF = activeCustom?.fahrenheit ?? activeDeviceProfile.fahrenheit;
  const displayName = state.name ?? slot.deviceName;
  const stateLabel = !state.connected ? "Disconnected" : !state.authenticated ? "Pairing" : Lorax.operatingStateName(state.operatingState);
  const charging = Lorax.isCharging(state.chargeState);

  useEffect(() => {
    const total = state.totalDabs;
    if (total === undefined) return;
    const key = cleaningKey(state.serial, slot.deviceName);
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) {
        setCleaningBaseline(Number(saved));
      } else {
        const baseline = total - (total % 100);
        localStorage.setItem(key, String(baseline));
        setCleaningBaseline(baseline);
      }
    } catch {
      setCleaningBaseline(total - (total % 100));
    }
  }, [state.serial, state.totalDabs, slot.deviceName]);

  const cleaningCount = state.totalDabs !== undefined && cleaningBaseline !== null ? Math.max(0, state.totalDabs - cleaningBaseline) : 0;

  const markCleaned = () => {
    if (state.totalDabs === undefined) return;
    const key = cleaningKey(state.serial, slot.deviceName);
    setCleaningBaseline(state.totalDabs);
    try { localStorage.setItem(key, String(state.totalDabs)); } catch { /* ignore */ }
  };

  const liveCoach = SessionCoach.liveInsight({
    currentFahrenheit: state.temperatureFahrenheit,
    targetFahrenheit: targetF,
    adjustmentCount: sessionBoostCount,
    isCoolingDown: state.operatingState === Lorax.OperatingState.fade,
  });

  const heatTitle = activeCustom
    ? `Heat to ${formatTemp(activeCustom.fahrenheit, s.units)}°`
    : targetF !== undefined
      ? `Heat to ${formatTemp(targetF, s.units)}°`
      : "Heat";

  const tempColor = state.temperatureFahrenheit !== undefined && s.heatColorsNumber
    ? heatColor(state.temperatureFahrenheit)
    : "var(--ink-2)";

  return (
    <>
      <Deck className="flex flex-col gap-4 relative">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="text-[22px] font-bold text-ink truncate">{displayName}</h2>
            {!state.connected && <span className="text-[13px] font-medium text-ink-2">Disconnected</span>}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {state.batteryPercent !== undefined && (
              <span className="text-[13px] font-medium text-ink-2 tnum">
                {state.batteryPercent}%{charging ? " ⚡" : ""}
              </span>
            )}
            <div className="relative">
              <button
                type="button"
                aria-label="Rig menu"
                onClick={() => setMenuOpen((v) => !v)}
                className="raised pressable w-9 h-9 rounded-full flex items-center justify-center text-ink-2 cursor-pointer"
              >
                <EllipsisIcon />
              </button>
              {menuOpen && (
                <div className="deck absolute right-0 mt-2 w-52 p-1.5 z-30 shadow-2xl flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); navigate("/lights"); }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[14px] font-medium text-ink hover:bg-white/5 flex items-center gap-2.5 bg-transparent border-0 cursor-pointer"
                  >
                    <BulbIcon size={16} /> Lantern & Lights
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); navigate("/presets"); }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[14px] font-medium text-ink hover:bg-white/5 flex items-center gap-2.5 bg-transparent border-0 cursor-pointer"
                  >
                    <SlidersIcon size={16} /> Edit Device Profiles
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); setImportOpen(true); }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[14px] font-medium text-ink hover:bg-white/5 flex items-center gap-2.5 bg-transparent border-0 cursor-pointer"
                  >
                    <PlusIcon size={16} /> Import Profile Link
                  </button>
                  {!snap.mock && (
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); void store.refreshConnection(); }}
                      className="w-full text-left px-3 py-2 rounded-xl text-[14px] font-medium text-ink hover:bg-white/5 flex items-center gap-2.5 bg-transparent border-0 cursor-pointer"
                    >
                      <RefreshIcon size={16} /> Refresh Connection
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); void (snap.mock ? store.stopMock() : store.disconnect()); }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[14px] font-semibold text-red-400 hover:bg-white/5 bg-transparent border-0 cursor-pointer"
                  >
                    {snap.mock ? "Exit Simulator" : "Disconnect"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Hero Temperature */}
        <div className="flex flex-col items-start">
          <div className="flex items-baseline gap-1">
            <span
              className="rounded-face text-[76px] font-extrabold leading-none tracking-[-0.03em] tnum transition-colors duration-300"
              style={{ color: tempColor }}
            >
              {formatTemp(state.temperatureFahrenheit, s.units)}
            </span>
            <span className="rounded-face text-[26px] font-semibold text-ink-2">°{s.units}</span>
          </div>
          <div className="text-[13px] font-medium text-ink-2 mt-1">{stateLabel}</div>
        </div>

        {/* Heat Curve */}
        <HeatCurveChart samples={history} target={targetF} maximum={630} />

        {/* Live Coach */}
        {heating && <SessionCoachCard title="Live Coach" message={liveCoach} />}

        {/* Session Button + Boost */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={!state.authenticated || !state.connected}
            onClick={() => void (heating ? store.stopSession() : store.startSession())}
            className="pressable flex-1 rounded-full py-4 px-5 text-[18px] font-semibold flex items-center justify-between gap-2 cursor-pointer"
            style={{
              background: heating ? "var(--raised)" : "var(--ember)",
              color: heating ? "var(--ink)" : "#1b2029",
              border: heating ? "1.5px solid rgba(139,92,246,0.6)" : "none",
            }}
          >
            <span className="flex items-center gap-2.5 mx-auto">
              {heating ? <StopIcon /> : <FlameIcon />}
              <span>{heating ? "Stop" : heatTitle}</span>
            </span>
            {heating && atTemp && remaining !== undefined && (
              <span className="text-[16px] font-semibold tnum text-ink/80">{Math.round(remaining)} s</span>
            )}
          </button>

          {heating && (
            <button
              type="button"
              aria-label="Boost"
              onClick={() => void store.boost()}
              className="raised pressable w-[56px] h-[56px] rounded-full flex items-center justify-center text-[var(--ember)] shrink-0 cursor-pointer"
            >
              <BoltIcon size={20} />
            </button>
          )}
        </div>

        {/* Profiles Strip */}
        <div className={`flex gap-2 overflow-x-auto pb-1 ${heating ? "opacity-50 pointer-events-none" : ""}`}>
          {visibleProfiles.map((p: Profile) => {
            const active = !activeCustom && p.slot === state.activeProfile;
            const detail = [p.name || undefined, p.seconds !== undefined ? `${Math.round(p.seconds)} s` : undefined]
              .filter(Boolean)
              .join(" · ");
            return (
              <div key={`dev-${p.slot}`} className="relative group shrink-0">
                <button
                  type="button"
                  onClick={() => void store.selectDeviceProfile(p.slot)}
                  className="pressable min-w-[82px] text-left py-2.5 px-3 rounded-[14px] flex flex-col gap-0.5 cursor-pointer border-0"
                  style={{
                    background: active ? "var(--ember)" : "var(--raised)",
                    color: active ? "#1b2029" : "var(--ink)",
                  }}
                >
                  <span className="rounded-face text-[17px] font-bold tnum">
                    {p.fahrenheit !== undefined ? `${formatTemp(p.fahrenheit, s.units)}°` : "—"}
                  </span>
                  <span className="text-[12px] font-medium truncate max-w-[120px] opacity-90">{detail || `Slot ${p.slot + 1}`}</span>
                </button>
              </div>
            );
          })}

          {customList.map((c) => {
            const active = activeCustom?.id === c.id;
            return (
              <div key={c.id} className="shrink-0 flex items-stretch gap-1">
                <button
                  type="button"
                  onClick={() => void store.selectCustomProfile(c)}
                  className="pressable min-w-[82px] text-left py-2.5 px-3 rounded-[14px] flex flex-col gap-0.5 cursor-pointer border-0"
                  style={{
                    background: active ? "var(--ember)" : "var(--raised)",
                    color: active ? "#1b2029" : "var(--ink)",
                  }}
                >
                  <span className="rounded-face text-[17px] font-bold tnum">{formatTemp(c.fahrenheit, s.units)}°</span>
                  <span className="text-[12px] font-medium truncate max-w-[120px] opacity-90">
                    {c.name} · {Math.round(c.seconds)} s
                  </span>
                </button>
                <div className="flex flex-col gap-1 justify-center">
                  <button
                    type="button"
                    aria-label={`Edit ${c.name}`}
                    onClick={() => setEditorTarget({ profile: c })}
                    className="raised w-6 h-6 rounded-lg flex items-center justify-center text-ink-2 text-[11px] cursor-pointer"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    aria-label={`Share ${c.name}`}
                    onClick={() => setSharingProfile(c)}
                    className="raised w-6 h-6 rounded-lg flex items-center justify-center text-ink-2 cursor-pointer"
                  >
                    <ShareIcon size={12} />
                  </button>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            aria-label="Add custom profile"
            onClick={() => setEditorTarget({ profile: null })}
            className="raised pressable shrink-0 min-w-[44px] min-h-[44px] rounded-[14px] flex items-center justify-center text-ink-2 cursor-pointer"
          >
            <PlusIcon />
          </button>
        </div>

        {/* Stats */}
        <div className="flex items-center justify-center py-1">
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-[22px] font-bold text-ink tnum">
              {state.totalDabs !== undefined ? state.totalDabs.toLocaleString() : "—"}
            </span>
            <span className="text-[13px] font-medium text-ink-2">Total dabs</span>
          </div>
        </div>

        {/* Stealth mode */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2.5 text-[16px] text-ink">
            <span className="text-ink-2"><EyeSlashIcon /></span>
            <span>Stealth mode</span>
          </div>
          <Toggle
            label="Stealth mode"
            disabled={!state.authenticated || !state.connected}
            on={state.stealthMode}
            onChange={(on) => void store.run("Stealth", () => device.setStealthMode(on))}
          />
        </div>

        {/* Cleaning reminder */}
        <div className="flex flex-col gap-2 pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[16px] text-ink">
              <span className={cleaningCount >= 100 ? "text-[var(--ember)]" : "text-ink-2"}>
                <SparklesIcon />
              </span>
              <span>Cleaning reminder</span>
            </div>
            <span className={`text-[15px] font-semibold tnum ${cleaningCount >= 100 ? "text-[var(--ember)]" : "text-ink"}`}>
              {Math.min(cleaningCount, 100)}/100
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#2c3340] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.min(cleaningCount, 100)}%`,
                background: cleaningCount >= 100 ? "var(--ember)" : "#f97316",
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-ink-2">
              {cleaningCount >= 100 ? "Time to clean your chamber." : ""}
            </span>
            <button
              type="button"
              onClick={markCleaned}
              className="text-[13px] font-medium text-[var(--ember)] bg-transparent border-0 cursor-pointer"
            >
              Reset counter
            </button>
          </div>
        </div>

        {slot.error && <p className="text-[13px] font-medium text-red-400">{slot.error}</p>}
      </Deck>

      {/* Quick actions row */}
      <div className="grid grid-cols-4 gap-2">
        <a href="#/presets" className="deck pressable p-3 no-underline flex flex-col items-center gap-1.5 text-ink">
          <SlidersIcon size={18} />
          <span className="text-[12px] font-semibold">Presets</span>
        </a>
        <a href="#/lights" className="deck pressable p-3 no-underline flex flex-col items-center gap-1.5 text-ink">
          <BulbIcon size={18} />
          <span className="text-[12px] font-semibold">Lights</span>
        </a>
        <a href="#/remote" className="deck pressable p-3 no-underline flex flex-col items-center gap-1.5 text-ink">
          <RadioWavesIcon size={18} />
          <span className="text-[12px] font-semibold">Remote</span>
        </a>
        <a href="#/voice" className="deck pressable p-3 no-underline flex flex-col items-center gap-1.5 text-ink">
          <MicIcon size={18} />
          <span className="text-[12px] font-semibold">Voice</span>
        </a>
      </div>

      {editorTarget && (
        <CustomProfileModal
          profile={editorTarget.profile}
          onClose={() => setEditorTarget(null)}
          onSave={(p) => {
            customProfiles.save(p);
            if (snap.selectedCustom?.id === p.id) void store.selectCustomProfile(p);
            setEditorTarget(null);
          }}
          onDelete={(id) => {
            customProfiles.delete(id);
            store.clearCustomSelection(id);
            setEditorTarget(null);
          }}
        />
      )}

      {sharingProfile && (
        <ProfileShareModal profile={sharingProfile} onClose={() => setSharingProfile(null)} />
      )}

      {importOpen && (
        <ImportProfileModal onClose={() => setImportOpen(false)} />
      )}
    </>
  );
}

function CustomProfileModal({
  profile,
  onClose,
  onSave,
  onDelete,
}: {
  profile: CustomProfile | null;
  onClose: () => void;
  onSave: (p: CustomProfile) => void;
  onDelete: (id: string) => void;
}) {
  const s = useSettings();
  const [name, setName] = useState(profile?.name ?? "");
  const [fahrenheit, setFahrenheit] = useState(Math.min(profile?.fahrenheit ?? 500, MAX_SAFE_FAHRENHEIT));
  const [seconds, setSeconds] = useState(profile?.seconds ?? 45);

  const save = () => {
    const trimmed = name.trim();
    onSave({
      id: profile?.id ?? crypto.randomUUID(),
      name: trimmed || "Custom",
      fahrenheit,
      seconds,
    });
  };

  return (
    <Modal title={profile ? "Edit profile" : "New profile"} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <input
          type="text"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="raised w-full rounded-xl px-3.5 py-3 text-[16px] text-ink bg-[#2c3340]"
        />

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[13px] font-medium text-ink-2">Temperature</div>
            <div className="text-[22px] font-bold rounded-face tnum text-ink">
              {formatTemp(fahrenheit, s.units)}°{s.units}
            </div>
          </div>
          <Stepper
            label="Temperature"
            value={fahrenheit}
            min={350}
            max={MAX_SAFE_FAHRENHEIT}
            step={5}
            format={(v) => `${formatTemp(v, s.units)}°`}
            onChange={setFahrenheit}
          />
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[13px] font-medium text-ink-2">Time</div>
            <div className="text-[22px] font-bold rounded-face tnum text-ink">{seconds} s</div>
          </div>
          <Stepper
            label="Time"
            value={seconds}
            min={15}
            max={180}
            step={5}
            format={(v) => `${v} s`}
            onChange={setSeconds}
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          {profile ? (
            <button
              type="button"
              onClick={() => onDelete(profile.id)}
              className="text-[15px] font-semibold text-red-400 bg-transparent border-0 cursor-pointer"
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-4">
            <button type="button" onClick={onClose} className="text-[15px] font-medium text-ink-2 bg-transparent border-0 cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              className="text-[16px] font-semibold text-[var(--ember)] bg-transparent border-0 cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function ProfileShareModal({ profile, onClose }: { profile: CustomProfile; onClose: () => void }) {
  const s = useSettings();
  const [copied, setCopied] = useState(false);
  const webUrl = profileShareUrl(profile);
  const appUrl = profileAppUrl(profile);

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `PeakTalk profile: ${profile.name}`,
          text: `Open this link to import my ${profile.name} heat profile (${formatTemp(profile.fahrenheit, s.units)}°${s.units} · ${Math.round(profile.seconds)} s).`,
          url: webUrl,
        });
        return;
      } catch { /* fallback to copy */ }
    }
    try {
      await navigator.clipboard.writeText(webUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  return (
    <Modal title={profile.name} onClose={onClose}>
      <div className="flex flex-col items-center gap-4">
        <QRCodeCard payload={webUrl} size={196} />
        <div className="text-[16px] text-ink font-medium tnum">
          {formatTemp(profile.fahrenheit, s.units)}°{s.units} · {Math.round(profile.seconds)} seconds
        </div>
        <button
          type="button"
          onClick={() => void share()}
          className="pressable w-full rounded-full py-3 px-4 text-[15px] font-semibold text-[#1b2029] flex items-center justify-center gap-2 border-0 cursor-pointer"
          style={{ background: "var(--ember)" }}
        >
          <ShareIcon />
          {copied ? "Copied Link!" : "Share Profile Link"}
        </button>
        <div className="text-[11px] text-ink-2 text-center break-all select-all">
          iOS App Link: {appUrl}
        </div>
      </div>
    </Modal>
  );
}

function ImportProfileModal({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleImport = () => {
    const imported = customProfiles.importShared(input);
    if (!imported) {
      setError("Paste a valid PeakTalk profile link.");
      return;
    }
    onClose();
  };

  return (
    <Modal title="Import Profile" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-ink-2">
          Paste a PeakTalk web profile link or `peaktalk://profile?data=...` link.
        </p>
        <input
          type="text"
          placeholder="https://.../?profile=... or peaktalk://profile?data=..."
          value={input}
          onChange={(e) => { setInput(e.target.value); setError(null); }}
          className="raised w-full rounded-xl px-3.5 py-2.5 text-[14px] text-ink bg-[#2c3340]"
        />
        {error && <p className="text-[13px] text-red-400">{error}</p>}
        <button
          type="button"
          onClick={handleImport}
          className="pressable w-full rounded-full py-3 text-[15px] font-semibold text-[#1b2029] border-0 cursor-pointer"
          style={{ background: "var(--ember)" }}
        >
          Import
        </button>
      </div>
    </Modal>
  );
}
