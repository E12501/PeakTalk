import { type ReactNode, useEffect, useState } from "react";
import QRCode from "qrcode";
import { back, navigate } from "./router";
import { formatTemp, useSettings } from "./settings";
import { heatColor } from "./theme";
import type { TempSample } from "./sessionHistory";

export function Wallpaper() {
  return (
    <div className="wallpaper" aria-hidden="true">
      <div className="blob blob-a" />
      <div className="blob blob-b" />
    </div>
  );
}

export function SessionEdgeGlow({ phase }: { phase: 0 | 1 | 2 }) {
  const cls = phase === 1 ? "edge-glow preheat" : phase === 2 ? "edge-glow ready" : "edge-glow";
  return <div className={cls} aria-hidden="true" />;
}

export function TopNav({
  title,
  onTitleTap,
  left,
  right,
  backTo,
  subtitle,
}: {
  title: string;
  onTitleTap?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  backTo?: string;
  subtitle?: string;
}) {
  return (
    <header className="sticky top-0 z-20 bg-[#1b2029]/85 backdrop-blur-md border-b border-white/[0.06]">
      <div className="mx-auto max-w-[540px] px-4 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-[44px]">
          {backTo !== undefined ? (
            <IconButton label="Back" onClick={() => (backTo ? navigate(backTo) : back())}>
              <ChevronLeft />
            </IconButton>
          ) : (
            left
          )}
        </div>
        <div className="flex flex-col items-center min-w-0">
          {onTitleTap ? (
            <button
              type="button"
              onClick={onTitleTap}
              className="text-[20px] font-bold tracking-[-0.01em] text-ink truncate bg-transparent border-0 p-0 cursor-pointer"
            >
              {title}
            </button>
          ) : (
            <h1 className="text-[19px] font-bold tracking-[-0.01em] text-ink truncate">{title}</h1>
          )}
          {subtitle && <span className="text-[11px] font-medium text-ink-2 truncate">{subtitle}</span>}
        </div>
        <div className="flex items-center justify-end gap-1.5 min-w-[44px]">
          {right}
        </div>
      </div>
    </header>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <main className="relative z-10 mx-auto max-w-[540px] px-4 pt-4 pb-24 flex flex-col gap-4">
      {children}
    </main>
  );
}

export function Deck({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`deck p-5 ${className}`}>{children}</section>;
}

export function IconButton({
  children,
  label,
  onClick,
  href,
  className = "",
}: {
  children: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  className?: string;
}) {
  const cls = `raised pressable w-10 h-10 rounded-full flex items-center justify-center text-ink shrink-0 no-underline ${className}`;
  if (href) {
    return (
      <a href={href} aria-label={label} className={cls}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cls}>
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, disabled, label }: {
  on: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative w-[50px] h-[30px] rounded-full shrink-0 transition-colors disabled:opacity-45"
      style={{ background: on ? "var(--ember)" : "#3a4252" }}
    >
      <span
        className="absolute top-[2px] w-[26px] h-[26px] rounded-full bg-white shadow transition-[left]"
        style={{ left: on ? 22 : 2 }}
      />
    </button>
  );
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={`${label}: less`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        className="raised pressable w-10 h-10 rounded-full flex items-center justify-center text-ink disabled:opacity-35"
      >
        <MinusIcon />
      </button>
      <span className="rounded-face font-bold text-[18px] min-w-[68px] text-center tnum">
        {format ? format(value) : value}
      </span>
      <button
        type="button"
        aria-label={`${label}: more`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        className="raised pressable w-10 h-10 rounded-full flex items-center justify-center text-ink disabled:opacity-35"
      >
        <PlusIcon />
      </button>
    </div>
  );
}

export function Row({
  title,
  detail,
  children,
  last,
}: {
  title: string;
  detail?: string;
  children?: ReactNode;
  last?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 min-h-[52px] py-2.5 ${last ? "" : "border-b"}`}
      style={{ borderColor: "var(--hairline)" }}
    >
      <span className="flex flex-col min-w-0">
        <span className="text-[15px] font-semibold text-ink">{title}</span>
        {detail && <span className="text-[12px] font-medium text-ink-2">{detail}</span>}
      </span>
      {children}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="text-[12px] font-bold uppercase tracking-wider text-ink-2 px-1 mt-2">{children}</div>;
}

export function SessionCoachCard({ title, message }: { title: string; message: string }) {
  return (
    <div className="raised rounded-2xl p-3.5 flex items-start gap-3">
      <span className="text-[var(--ember)] mt-0.5 shrink-0">
        <SparklesIcon />
      </span>
      <div className="min-w-0">
        <div className="text-[14px] font-bold text-ink">{title}</div>
        <p className="text-[13px] font-medium text-ink-2 mt-0.5 leading-snug">{message}</p>
      </div>
    </div>
  );
}

export function HeatCurveChart({
  samples,
  target,
  maximum = 630,
}: {
  samples: TempSample[];
  target?: number;
  maximum?: number;
}) {
  const s = useSettings();
  const W = 360;
  const H = 120;
  const minF = 50;
  const maxF = Math.max(maximum, target ?? 0, ...(samples.map((x) => x.f)));
  const current = samples.length > 0 ? samples[samples.length - 1]!.f : 100;
  const color = heatColor(current);

  const y = (f: number) => {
    const clamped = Math.min(Math.max(f, minF), maxF);
    return H - 10 - ((clamped - minF) / (maxF - minF)) * (H - 20);
  };

  const gridVals = [200, 400, 600].filter((v) => v < maxF);

  let linePath = "";
  let areaPath = "";
  if (samples.length >= 2) {
    const t0 = samples[0]!.t;
    const t1 = Math.max(samples[samples.length - 1]!.t, t0 + 1000);
    const x = (t: number) => 28 + ((t - t0) / (t1 - t0)) * (W - 36);
    linePath = samples.map((pt, i) => `${i === 0 ? "M" : "L"}${x(pt.t).toFixed(1)} ${y(pt.f).toFixed(1)}`).join(" ");
    const firstX = x(samples[0]!.t).toFixed(1);
    const lastX = x(samples[samples.length - 1]!.t).toFixed(1);
    areaPath = `${linePath} L${lastX} ${H - 10} L${firstX} ${H - 10} Z`;
  }

  return (
    <div className="relative h-[120px] w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible" role="img" aria-label="Temperature heat curve">
        <defs>
          <linearGradient id="heatAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridVals.map((v) => (
          <g key={v}>
            <line x1={28} x2={W - 4} y1={y(v)} y2={y(v)} stroke="var(--hairline)" strokeWidth="1" />
            <text x={0} y={y(v) + 3} fontSize="10" fill="#9aa3b2">
              {formatTemp(v, s.units)}
            </text>
          </g>
        ))}
        {target !== undefined && (
          <g>
            <line x1={28} x2={W - 4} y1={y(target)} y2={y(target)} stroke="rgba(154,163,178,0.65)" strokeDasharray="4 4" strokeWidth="1" />
            <text x={W - 6} y={y(target) - 4} textAnchor="end" fontSize="11" fontWeight="600" fill="#9aa3b2">
              {formatTemp(target, s.units)}°
            </text>
          </g>
        )}
        {areaPath && <path d={areaPath} fill="url(#heatAreaGrad)" />}
        {linePath && <path d={linePath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {samples.length < 2 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-[13px] font-medium text-ink-2">Start a session to see the heat curve</span>
        </div>
      )}
    </div>
  );
}

export function QRCodeCard({ payload, size = 180 }: { payload: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let active = true;
    if (!payload) {
      setSvg("");
      return;
    }
    void QRCode.toString(payload, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } })
      .then((out) => { if (active) setSvg(out); })
      .catch(() => { if (active) setSvg(""); });
    return () => { active = false; };
  }, [payload]);

  if (!svg) return null;
  return (
    <div
      className="bg-white rounded-[20px] p-3 mx-auto flex items-center justify-center"
      style={{ width: size, height: size }}
      aria-label="QR code"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4">
      <div className="deck w-full sm:max-w-[440px] rounded-b-none sm:rounded-3xl p-5 max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[19px] font-bold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="text-[14px] font-semibold text-[var(--ember)] bg-transparent border-0 cursor-pointer">
            Done
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---- Icons ------------------------------------------------------------------

const I = ({ children, size = 20, fill = false }: { children: ReactNode; size?: number; fill?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill ? "currentColor" : "none"}
    stroke={fill ? "none" : "currentColor"}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const FlameIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size} fill>
    <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 1-3s0 3 2 3c1 0 1-1 1-2 0-2-1-3 1-9z" />
  </I>
);
export const StopIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <rect width="14" height="14" rx="3.5" fill="currentColor" />
  </svg>
);
export const BoltIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size} fill><path d="M13 2 4 14h6l-1 8 9-12h-6z" /></I>
);
export const RadioWavesIcon = ({ size = 19 }: { size?: number }) => (
  <I size={size}>
    <circle cx="12" cy="12" r="2" />
    <path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14" />
  </I>
);
export const ClockHistoryIcon = ({ size = 19 }: { size?: number }) => (
  <I size={size}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3 2" />
  </I>
);
export const SparklesIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </I>
);
export const EyeSlashIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
    <path d="M1 1l22 22" />
  </I>
);
export const SlidersIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2.5" />
    <circle cx="10" cy="17" r="2.5" />
  </I>
);
export const BulbIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.6 1 1.3 1 2.5h6c0-1.2.3-1.9 1-2.5A6 6 0 0 0 12 3z" />
  </I>
);
export const GearIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1L14.5 3h-5l-.4 2.6a7 7 0 0 0-1.7 1l-2.3-1-2 3.4L5.1 11a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.7 1l.4 2.6h5l.4-2.6a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5c.1-.3.1-.7.1-1z" />
  </I>
);
export const PlusIcon = ({ size = 18 }: { size?: number }) => <I size={size}><path d="M12 5v14M5 12h14" /></I>;
export const MinusIcon = ({ size = 18 }: { size?: number }) => <I size={size}><path d="M5 12h14" /></I>;
export const ShareIcon = ({ size = 17 }: { size?: number }) => (
  <I size={size}><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" /></I>
);
export const EllipsisIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size} fill>
    <circle cx="5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="19" cy="12" r="1.7" />
  </I>
);
export const RefreshIcon = ({ size = 17 }: { size?: number }) => (
  <I size={size}>
    <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
    <path d="M16 16h5v5" />
  </I>
);
export const ChevronLeft = () => <I size={18}><path d="M15 5l-7 7 7 7" /></I>;
export const ChevronRight = () => <I size={16}><path d="M9 5l7 7-7 7" /></I>;
export const TrashIcon = ({ size = 17 }: { size?: number }) => (
  <I size={size}>
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
  </I>
);
export const MicIcon = ({ size = 18 }: { size?: number }) => (
  <I size={size}>
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0" />
    <path d="M12 19v3M8 22h8" />
  </I>
);
