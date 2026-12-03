import { useRef, useState } from "react";
import { Lorax } from "../../rigkit";
import { store, useRigs } from "../store";
import { Deck, Page, Row, SectionLabel, Toggle, TopNav } from "../ui";

const lanternColors: [string, Lorax.Color][] = [
  ["White", { red: 255, green: 240, blue: 220, mode: 1 }],
  ["Amber", { red: 255, green: 150, blue: 40, mode: 1 }],
  ["Red", { red: 230, green: 40, blue: 50, mode: 1 }],
  ["Pink", { red: 255, green: 90, blue: 170, mode: 1 }],
  ["Purple", { red: 139, green: 92, blue: 246, mode: 1 }],
  ["Blue", { red: 50, green: 110, blue: 255, mode: 1 }],
  ["Cyan", { red: 40, green: 200, blue: 230, mode: 1 }],
  ["Green", { red: 60, green: 210, blue: 110, mode: 1 }],
];

function useDebouncedWrite(write: (v: number) => void, delay = 300) {
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  return (v: number) => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => write(v), delay);
  };
}

export function LightsScreen() {
  const snap = useRigs();
  const rig = snap.peakPro;
  const [bright, setBright] = useState(200);
  const writeBright = useDebouncedWrite((v) => {
    if (rig) void store.run("Brightness", () => rig.device.setLanternBrightness(v));
  });

  if (!rig) {
    return (
      <>
        <TopNav title="Lights" backTo="/" />
        <Page>
          <Deck>
            <p className="text-[14px] text-ink-2">Connect your Peak Pro first to control lantern and stealth mode.</p>
          </Deck>
        </Page>
      </>
    );
  }

  const { state, device } = rig;
  const cur = state.lanternColor;

  return (
    <>
      <TopNav title="Lights" subtitle="Lantern & profile glow" backTo="/" />
      <Page>
        <Deck className="py-1">
          <Row title="Lantern" detail="Ambient light (2-hour timer)">
            <Toggle on={state.lanternOn} label="Lantern" onChange={(v) => void store.run("Lantern", () => device.setLantern(v))} />
          </Row>
          <Row title="Stealth mode" detail="All LEDs off" last>
            <Toggle on={state.stealthMode} label="Stealth" onChange={(v) => void store.run("Stealth", () => device.setStealthMode(v))} />
          </Row>
        </Deck>

        <SectionLabel>Lantern color</SectionLabel>
        <div className="grid grid-cols-8 gap-2.5">
          {lanternColors.map(([name, c]) => {
            const active = cur && cur.red === c.red && cur.green === c.green && cur.blue === c.blue;
            return (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={!!active}
                onClick={() => void store.run("Lantern color", () => device.setLantern(true, c))}
                className="pressable aspect-square rounded-full cursor-pointer"
                style={{
                  background: `rgb(${c.red} ${c.green} ${c.blue})`,
                  border: active ? "2px solid var(--ink)" : "1px solid rgba(255,255,255,0.2)",
                }}
              />
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {([
            ["Pulsing", Lorax.LanternAnimation.pulsing],
            ["Rotating", Lorax.LanternAnimation.rotating],
            ["Disco", Lorax.LanternAnimation.disco],
          ] as const).map(([label, raw]) => (
            <button
              key={label}
              type="button"
              onClick={() => void store.run(label, () => device.setLanternAnimation(raw))}
              className="deck pressable h-11 text-[14px] font-semibold text-ink cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>

        <Deck className="flex flex-col gap-2">
          <div className="flex justify-between text-[15px] font-semibold">
            <label htmlFor="lbright">Lantern brightness</label>
            <span className="text-ink-2 tnum">{Math.round((bright / 255) * 100)}%</span>
          </div>
          <input
            id="lbright"
            type="range"
            min={0}
            max={255}
            value={bright}
            onChange={(e) => {
              const v = Number(e.target.value);
              setBright(v);
              writeBright(v);
            }}
          />
        </Deck>

        <Deck className="py-1">
          <Row title="Rig name" detail={[state.name ?? rig.deviceName, state.model, state.firmware].filter(Boolean).join(" · ")} last>
            <button
              type="button"
              onClick={() => {
                const n = prompt("Name this Peak Pro", state.name ?? "");
                if (n?.trim()) void store.run("Rename", () => device.setDeviceName(n.trim()));
              }}
              className="raised pressable h-9 px-4 rounded-full text-[13px] font-semibold text-ink cursor-pointer"
            >
              Rename
            </button>
          </Row>
        </Deck>

        {rig.error && <p className="text-[13px] text-red-400">{rig.error}</p>}
      </Page>
    </>
  );
}
