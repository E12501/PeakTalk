import { navigate } from "../router";
import {
  SessionCoach,
  type SessionRecord,
  sessionAverageF,
  sessionBatteryUsed,
  sessionDurationSeconds,
  sessionHistory,
  sessionPeakF,
  useSessionHistory,
} from "../sessionHistory";
import { formatTemp, useSettings } from "../settings";
import { heatColor } from "../theme";
import {
  ChevronRight,
  ClockHistoryIcon,
  Deck,
  FlameIcon,
  HeatCurveChart,
  IconButton,
  Page,
  SessionCoachCard,
  TopNav,
  TrashIcon,
} from "../ui";

function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

export function HistoryScreen({ id }: { id?: string }) {
  const sessions = useSessionHistory();

  if (id) {
    const found = sessions.find((s) => s.id === id);
    if (!found) {
      return (
        <>
          <TopNav title="Session" backTo="/history" />
          <Page>
            <Deck>
              <p className="text-[14px] text-ink-2">Session not found.</p>
            </Deck>
          </Page>
        </>
      );
    }
    return <SessionDetail session={found} />;
  }

  return (
    <>
      <TopNav title="Session History" backTo="/" />
      <Page>
        {sessions.length === 0 ? (
          <Deck className="py-12 flex flex-col items-center text-center gap-2">
            <span className="text-ink-2"><ClockHistoryIcon size={32} /></span>
            <h2 className="text-[18px] font-bold text-ink mt-1">No Sessions Yet</h2>
            <p className="text-[14px] text-ink-2 max-w-[280px]">
              Completed sessions will appear here with their temperature curves.
            </p>
          </Deck>
        ) : (
          <>
            <PersonalInsightsCard sessions={sessions} />

            <Deck className="p-0 overflow-hidden">
              {sessions.map((session, i) => (
                <SessionRow key={session.id} session={session} last={i === sessions.length - 1} />
              ))}
            </Deck>

            <button
              type="button"
              onClick={() => {
                if (confirm("Clear all saved sessions on this device?")) sessionHistory.clear();
              }}
              className="text-[13px] font-semibold text-ink-2 underline self-start px-1 bg-transparent border-0 cursor-pointer"
            >
              Clear history
            </button>
          </>
        )}
      </Page>
    </>
  );
}

function PersonalInsightsCard({ sessions }: { sessions: SessionRecord[] }) {
  const s = useSettings();

  const profileCounts = new Map<string, number>();
  for (const item of sessions) {
    if (item.profileName) {
      profileCounts.set(item.profileName, (profileCounts.get(item.profileName) ?? 0) + 1);
    }
  }
  let mostUsed = "—";
  let bestCount = 0;
  for (const [name, count] of profileCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      mostUsed = name;
    }
  }

  const avgTemps = sessions.map(sessionAverageF).filter((v): v is number => v !== undefined);
  const avgTemp = avgTemps.length
    ? `${formatTemp(avgTemps.reduce((a, b) => a + b, 0) / avgTemps.length, s.units)}°${s.units}`
    : "—";

  const longest = sessions.length
    ? formatDuration(Math.max(...sessions.map(sessionDurationSeconds)))
    : "—";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(today);
    start.setDate(today.getDate() - (6 - i));
    const end = new Date(start);
    end.setDate(start.getDate() + 1);
    const count = sessions.filter((item) => item.startedAt >= start.getTime() && item.startedAt < end.getTime()).length;
    return {
      key: start.toDateString(),
      label: start.toLocaleDateString([], { weekday: "narrow" }),
      count,
    };
  });
  const weeklyTotal = days.reduce((sum, d) => sum + d.count, 0);
  const maxWeekly = Math.max(1, ...days.map((d) => d.count));

  const batteryUsage = sessions.map(sessionBatteryUsed).filter((v): v is number => v !== undefined && v > 0);
  const batteryInsight = batteryUsage.length
    ? (() => {
        const avg = batteryUsage.reduce((a, b) => a + b, 0) / batteryUsage.length;
        const projected = Math.round(100 / Math.max(avg, 1));
        return `Average battery use is ${Math.round(avg)}% per session—about ${projected} sessions per charge.`;
      })()
    : "Battery patterns will appear after a few new sessions.";

  return (
    <Deck className="flex flex-col gap-4">
      <h2 className="text-[20px] font-bold text-ink">Personal Records & Insights</h2>

      <div className="grid grid-cols-2 gap-3">
        <Metric label="Most used" value={mostUsed} />
        <Metric label="Average temp" value={avgTemp} />
        <Metric label="Longest" value={longest} />
        <Metric label="This week" value={`${weeklyTotal} sessions`} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[14px] font-bold text-ink">Weekly activity</div>
        <div className="h-[74px] flex items-end gap-2">
          {days.map((d) => {
            const h = Math.max(5, Math.round((d.count / maxWeekly) * 52));
            return (
              <div key={d.key} className="flex-1 flex flex-col items-center gap-1.5">
                <div
                  className="w-full rounded"
                  style={{
                    height: `${h}px`,
                    background: d.count === 0 ? "var(--raised)" : "var(--ember)",
                  }}
                />
                <span className="text-[11px] text-ink-2">{d.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-[13px] text-ink-2 m-0">{batteryInsight}</p>
    </Deck>
  );
}

function SessionRow({ session, last }: { session: SessionRecord; last: boolean }) {
  const s = useSettings();
  const dur = formatDuration(sessionDurationSeconds(session));
  const dateStr = new Date(session.startedAt).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <a
      href={`#/history/${session.id}`}
      className={`flex items-center gap-3.5 px-4 py-3.5 no-underline text-ink hover:bg-white/[0.03] ${last ? "" : "border-b"}`}
      style={{ borderColor: "var(--hairline)" }}
    >
      <div
        className="w-9 h-9 rounded-full raised flex items-center justify-center shrink-0"
        style={{ color: heatColor(session.targetFahrenheit ?? 450) }}
      >
        <FlameIcon size={17} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-semibold text-ink truncate">
          {session.profileName ?? session.deviceName}
        </div>
        <div className="text-[12px] text-ink-2">{dateStr}</div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-[15px] font-semibold text-ink tnum">
          {session.targetFahrenheit !== undefined ? `${formatTemp(session.targetFahrenheit, s.units)}°${s.units}` : "—"}
        </div>
        <div className="text-[12px] text-ink-2 tnum">{dur}</div>
      </div>
      <span className="text-ink-2"><ChevronRight /></span>
    </a>
  );
}

function SessionDetail({ session }: { session: SessionRecord }) {
  const s = useSettings();
  const peak = sessionPeakF(session);
  const avg = sessionAverageF(session);
  const actualDur = formatDuration(sessionDurationSeconds(session));
  const plannedDur = session.plannedSeconds !== undefined ? formatDuration(session.plannedSeconds) : "—";
  const dateStr = new Date(session.startedAt).toLocaleString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <>
      <TopNav
        title="Peak Pro"
        backTo="/history"
        right={
          <IconButton
            label="Delete session"
            onClick={() => {
              sessionHistory.delete(session.id);
              navigate("/history");
            }}
          >
            <TrashIcon />
          </IconButton>
        }
      />
      <Page>
        <Deck className="flex flex-col gap-5">
          <div>
            <h2 className="text-[22px] font-bold text-ink">{session.profileName ?? session.deviceName}</h2>
            <p className="text-[13px] text-ink-2 mt-0.5">{dateStr}</p>
          </div>

          <HeatCurveChart samples={session.samples} target={session.targetFahrenheit} maximum={750} />

          <SessionCoachCard title="Session Insight" message={SessionCoach.completedInsight(session)} />

          <div className="grid grid-cols-3 gap-2">
            <Metric
              label="Target"
              value={session.targetFahrenheit !== undefined ? `${formatTemp(session.targetFahrenheit, s.units)}°` : "—"}
            />
            <Metric label="Peak" value={peak !== undefined ? `${formatTemp(peak, s.units)}°` : "—"} />
            <Metric label="Average" value={avg !== undefined ? `${formatTemp(avg, s.units)}°` : "—"} />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Metric label="Actual" value={actualDur} />
            <Metric label="Planned" value={plannedDur} />
            <Metric label="Boosts" value={String(session.adjustmentCount ?? 0)} />
          </div>
        </Deck>
      </Page>
    </>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center text-center gap-0.5">
      <span className="text-[15px] font-bold text-ink tnum truncate max-w-full">{value}</span>
      <span className="text-[12px] font-medium text-ink-2">{label}</span>
    </div>
  );
}
