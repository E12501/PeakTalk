import { formatTemp, useSettings } from "../settings";
import { store, useRigs } from "../store";
import { ChevronRight, Deck, Page, TopNav } from "../ui";

export function PresetsScreen() {
  const snap = useRigs();
  const s = useSettings();
  const slot = snap.peakPro;

  return (
    <>
      <TopNav title="Device Profiles" subtitle="Peak Pro slots 1–4" backTo="/" />
      <Page>
        {!slot ? (
          <Deck>
            <p className="text-[14px] text-ink-2">Connect your Peak Pro first to view or edit its built-in slots.</p>
          </Deck>
        ) : (
          <Deck className="p-0 overflow-hidden">
            {store.visibleProfiles().map((p, i, arr) => {
              const active = !snap.activeCustom && p.slot === slot.state.activeProfile;
              return (
                <a
                  key={p.slot}
                  href={`#/presets/p${p.slot}`}
                  className={`flex items-center gap-3.5 px-4 py-4 no-underline text-ink hover:bg-white/[0.03] ${i < arr.length - 1 ? "border-b" : ""}`}
                  style={{ borderColor: "var(--hairline)" }}
                >
                  <span className="rounded-face text-[28px] font-extrabold tnum w-[70px]">
                    {p.fahrenheit !== undefined ? `${formatTemp(p.fahrenheit, s.units)}°` : "—"}
                  </span>
                  <span className="flex flex-col gap-0.5 flex-1 min-w-0">
                    <span className="text-[16px] font-semibold flex items-center gap-2">
                      {p.name || `Profile ${p.slot + 1}`}
                      {active && (
                        <span
                          className="text-[11px] font-bold px-2 py-0.5 rounded-full text-[#1b2029]"
                          style={{ background: "var(--ember)" }}
                        >
                          Active
                        </span>
                      )}
                    </span>
                    <span className="text-[13px] font-medium text-ink-2">
                      {p.seconds !== undefined ? `${Math.round(p.seconds)} s` : "—"}
                    </span>
                  </span>
                  {p.color && (
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                      style={{ background: `rgb(${p.color.red} ${p.color.green} ${p.color.blue})` }}
                    />
                  )}
                  <span className="text-ink-2"><ChevronRight /></span>
                </a>
              );
            })}
          </Deck>
        )}
        <p className="text-[12px] text-ink-2 px-1">
          Changes are written directly to your Peak Pro so the physical button matches.
        </p>
      </Page>
    </>
  );
}
