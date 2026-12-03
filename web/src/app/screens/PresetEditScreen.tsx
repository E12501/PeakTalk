import { useEffect, useState } from "react";
import { Temperature } from "../../rigkit";
import { navigate } from "../router";
import { formatTemp, useSettings } from "../settings";
import { store, useRigs } from "../store";
import { Deck, Page, Row, Stepper, TopNav } from "../ui";

export function PresetEditScreen({ slot: slotIndex }: { slot: number }) {
  const snap = useRigs();
  const s = useSettings();
  const rig = snap.peakPro;
  const profile = rig ? store.visibleProfiles()[slotIndex] : undefined;

  const [f, setF] = useState(Math.round(profile?.fahrenheit ?? 500));
  const [secs, setSecs] = useState(Math.round(profile?.seconds ?? 60));
  const [name, setName] = useState(profile?.name ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setF(Math.round(profile.fahrenheit ?? 500));
      setSecs(Math.round(profile.seconds ?? 60));
      setName(profile.name);
    }
  }, [profile?.slot]);

  if (!rig || !profile) {
    return (
      <>
        <TopNav title="Profile" backTo="/presets" />
        <Page>
          <Deck>
            <p className="text-[14px] text-ink-2">Connect your Peak Pro first.</p>
          </Deck>
        </Page>
      </>
    );
  }

  const save = async () => {
    setSaving(true);
    await store.run("Save profile", async () => {
      if (Math.round(profile.fahrenheit ?? 0) !== f) await rig.device.setProfileTemperature(slotIndex, f);
      if (Math.round(profile.seconds ?? 0) !== secs) await rig.device.setProfileDuration(slotIndex, secs);
      if (profile.name !== name && name.trim()) await rig.device.setProfileName(slotIndex, name.trim());
    });
    setSaving(false);
    navigate("/presets");
  };

  return (
    <>
      <TopNav
        title={profile.name || `Profile ${slotIndex + 1}`}
        subtitle={`Slot ${slotIndex + 1}`}
        backTo="/presets"
        right={
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="pressable px-4 py-1.5 rounded-full text-[14px] font-semibold text-[#1b2029] border-0 cursor-pointer"
            style={{ background: "var(--ember)" }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        }
      />
      <Page>
        <Deck className="flex flex-col items-center gap-4">
          <div className="flex items-baseline gap-1">
            <span className="rounded-face text-[76px] font-extrabold leading-none tnum text-ink">
              {formatTemp(f, s.units)}
            </span>
            <span className="rounded-face text-[26px] font-semibold text-ink-2">°{s.units}</span>
          </div>
          <div className="text-[13px] font-medium text-ink-2">
            {s.units === "F" ? `${Math.round(Temperature.cFromF(f))} °C` : `${Math.round(f)} °F`}
          </div>
          <input
            type="range"
            min={350}
            max={620}
            step={1}
            value={f}
            onChange={(e) => setF(Number(e.target.value))}
          />
        </Deck>

        <Deck className="py-1">
          <Row title="Duration" detail="15 to 180 seconds">
            <Stepper value={secs} min={15} max={180} step={5} format={(v) => `${v} s`} label="Duration" onChange={setSecs} />
          </Row>
          <Row title="Name" last>
            <input
              type="text"
              maxLength={16}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="raised rounded-xl px-3 py-1.5 text-[15px] font-semibold text-right text-ink w-[150px] bg-[#2c3340]"
            />
          </Row>
        </Deck>

        {rig.error && <p className="text-[13px] text-red-400">{rig.error}</p>}
      </Page>
    </>
  );
}
