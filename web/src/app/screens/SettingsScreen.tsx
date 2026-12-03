import { settings, useSettings } from "../settings";
import { store, useRigs } from "../store";
import { Deck, Page, Row, SectionLabel, Toggle, TopNav } from "../ui";

export function SettingsScreen() {
  const s = useSettings();
  const snap = useRigs();

  return (
    <>
      <TopNav title="Settings" backTo="/" />
      <Page>
        <SectionLabel>Display</SectionLabel>
        <Deck className="py-1">
          <Row title="Temperature units">
            <div className="raised rounded-xl p-0.5 flex gap-0.5">
              {(["F", "C"] as const).map((u) => {
                const active = s.units === u;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => settings.update({ units: u })}
                    className="px-3 py-1 rounded-lg text-[13px] font-bold border-0 cursor-pointer"
                    style={{
                      background: active ? "var(--ember)" : "transparent",
                      color: active ? "#1b2029" : "var(--ink-2)",
                    }}
                  >
                    °{u}
                  </button>
                );
              })}
            </div>
          </Row>

          <Row title="Heat colors the temperature" detail="Slate when cold, ember to white-hot while heating">
            <Toggle
              label="Heat colors"
              on={s.heatColorsNumber}
              onChange={(v) => settings.update({ heatColorsNumber: v })}
            />
          </Row>

          <Row title="Ambient background glow" last>
            <Toggle
              label="Ambient glow"
              on={s.ambientGlow}
              onChange={(v) => settings.update({ ambientGlow: v })}
            />
          </Row>
        </Deck>

        <SectionLabel>Device</SectionLabel>
        <Deck className="py-1">
          <Row
            title="Peak Pro"
            detail={snap.peakPro ? (snap.mock ? "Simulated device active" : "Connected over Bluetooth") : "Not connected"}
          >
            {snap.peakPro ? (
              <button
                type="button"
                onClick={() => void (snap.mock ? store.stopMock() : store.disconnect())}
                className="raised pressable px-3.5 py-1.5 rounded-full text-[13px] font-semibold text-red-400 cursor-pointer"
              >
                {snap.mock ? "Exit Sim" : "Disconnect"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void store.startMock(false)}
                className="raised pressable px-3.5 py-1.5 rounded-full text-[13px] font-semibold text-[var(--ember)] cursor-pointer"
              >
                Start Simulator
              </button>
            )}
          </Row>
          <Row title="PeakTalk Remote" detail="Host or control a rig over the internet" last>
            <a href="#/remote" className="raised pressable px-3.5 py-1.5 rounded-full text-[13px] font-semibold text-ink no-underline">
              Open
            </a>
          </Row>
        </Deck>

        <p className="text-[12px] text-ink-2 px-1">
          PeakTalk Web {__APP_VERSION__} · Nothing leaves your device except signed Remote commands over ntfy.sh when you use Remote mode.
        </p>
      </Page>
    </>
  );
}
