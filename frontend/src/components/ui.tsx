import { ReactNode } from "react";
import { Link } from "react-router-dom";

// Status colours are defined once so an incident reads the same on every page.
const TONES = {
  blue: "border-blue-200 bg-blue-50 text-blue-700", violet: "border-violet-200 bg-violet-50 text-violet-700", amber: "border-amber-200 bg-amber-50 text-amber-800",
  indigo: "border-indigo-200 bg-indigo-50 text-indigo-700", green: "border-emerald-200 bg-emerald-50 text-emerald-700", red: "border-red-200 bg-red-50 text-red-700",
  orange: "border-orange-200 bg-orange-50 text-orange-700", yellow: "border-yellow-200 bg-yellow-50 text-yellow-800", slate: "border-slate-200 bg-slate-100 text-slate-600",
} as const;
export type Tone = keyof typeof TONES;
const DOT: Record<Tone, string> = { blue: "bg-blue-500", violet: "bg-violet-500", amber: "bg-amber-500", indigo: "bg-indigo-500", green: "bg-emerald-500", red: "bg-red-500", orange: "bg-orange-500", yellow: "bg-yellow-500", slate: "bg-slate-400" };

export const STATUS_TONE: Record<string, Tone> = { open: "blue", investigating: "violet", awaiting_approval: "amber", recovering: "indigo", resolved: "green", failed: "red" };
export const SEVERITY_TONE: Record<string, Tone> = { critical: "red", high: "orange", medium: "yellow", low: "slate" };
export const HEALTH_TONE: Record<string, Tone> = { healthy: "green", degraded: "amber", unreachable: "red" };
export const RISK_TONE: Record<string, Tone> = { high: "red", medium: "amber", low: "green" };

export const label = (s: string) => s.replace(/_/g, " ");

export function Badge({ text, tone = "slate", dot = true }: { text: string; tone?: Tone | string; dot?: boolean }) {
  const t: Tone = tone in TONES ? (tone as Tone) : "slate";
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-1.5 py-px text-2xs font-medium capitalize ${TONES[t]}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT[t]}`} aria-hidden="true" />}{label(text)}
    </span>
  );
}
export const StatusBadge = ({ status }: { status: string }) => <Badge text={status} tone={STATUS_TONE[status]} />;
export const SeverityBadge = ({ severity }: { severity: string }) => <Badge text={severity} tone={SEVERITY_TONE[severity]} />;
export const HealthBadge = ({ status }: { status: string }) => <Badge text={status} tone={HEALTH_TONE[status]} />;

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h1 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h1>{subtitle && <p className="mt-0.5 text-slate-500">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, right, className = "", flush = false }: { title?: ReactNode; children: ReactNode; right?: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`rounded-md border border-slate-200 bg-white ${className}`}>
      {(title || right) && (
        <div className="flex min-h-[40px] items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
          {title && <h2 className="text-[13px] font-semibold text-slate-800">{title}</h2>}
          {right && <div className="text-xs text-slate-500">{right}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

export function Stat({ label: l, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3" data-testid={`stat-${l}`}>
      <div className="truncate text-2xs font-medium uppercase tracking-wide text-slate-500">{l}</div>
      <div className={`mt-1 truncate text-xl font-semibold tabular-nums ${tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-600" : "text-slate-900"}`}>{value}</div>
      {hint && <div className="mt-0.5 truncate text-2xs text-slate-500">{hint}</div>}
    </div>
  );
}

/** Stats share one bordered strip with hairline dividers instead of a row of separate cards. */
export const StatStrip = ({ children, cols = "grid-cols-2 md:grid-cols-4" }: { children: ReactNode; cols?: string }) => (
  <div className={`grid gap-px overflow-hidden rounded-md border border-slate-200 bg-slate-200 ${cols}`}>{children}</div>
);

export const Loading = ({ text = "Loading..." }: { text?: string }) => (
  <div role="status" className="flex items-center gap-2 py-6 text-slate-500">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-500" />
    {text}
  </div>
);

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-red-800">
      <div className="font-medium">Something went wrong</div>
      <div className="mt-0.5 text-red-700">{message}</div>
      {onRetry && <button onClick={onRetry} className="mt-2 rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50">Retry</button>}
    </div>
  );
}

export const EmptyState = ({ title, hint }: { title: string; hint?: ReactNode }) => (
  <div className="rounded-md border border-dashed border-slate-300 px-6 py-8 text-center">
    <div className="font-medium text-slate-700">{title}</div>
    {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
  </div>
);

/** Renders loading / error / empty / content for an async resource. */
export function Async<T>({ state, empty, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; empty?: (d: T) => boolean | undefined; children: (d: T) => ReactNode }) {
  if (state.error && !state.data) return <ErrorState message={state.error} onRetry={state.reload} />;
  if (state.loading && !state.data) return <Loading />;
  if (!state.data) return null;
  if (empty?.(state.data)) return <EmptyState title="Nothing to show yet" />;
  return <>{children(state.data)}</>;
}

export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const btn = "rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
      <span>{total} total</span>
      <div className="flex items-center gap-2">
        <button disabled={page <= 1} onClick={() => onChange(page - 1)} className={btn}>Prev</button>
        <span>Page {page} / {pages}</span>
        <button disabled={page >= pages} onClick={() => onChange(page + 1)} className={btn}>Next</button>
      </div>
    </div>
  );
}

export const fmtTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "-");
export const fmtSeconds = (s: number | null | undefined) => (s == null ? "n/a" : s < 90 ? `${s.toFixed(1)}s` : s < 5400 ? `${(s / 60).toFixed(1)}m` : `${(s / 3600).toFixed(1)}h`);
export const fmtPct = (v: number | null | undefined) => (v == null ? "n/a" : `${(v * 100).toFixed(1)}%`);
export const fmtMs = (s: number | null | undefined) => (s == null ? "n/a" : s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);
export function ago(iso?: string | null) {
  if (!iso) return "-";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
}

export const IncidentLink = ({ id, children }: { id: string; children?: ReactNode }) => (
  <Link className="font-medium text-indigo-600 hover:underline" to={`/incidents/${id}`}>{children ?? id.slice(0, 8)}</Link>
);

const BUTTONS = {
  default: "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
  primary: "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700",
  danger: "border-red-300 bg-white text-red-700 hover:bg-red-50",
  success: "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700",
};
export const buttonClass = (tone: keyof typeof BUTTONS = "default") => `inline-flex items-center justify-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BUTTONS[tone]}`;

export function Button({ children, onClick, disabled, tone = "default", type = "button", title }: { children: ReactNode; onClick?: () => void; disabled?: boolean; tone?: keyof typeof BUTTONS; type?: "button" | "submit"; title?: string }) {
  return <button type={type} onClick={onClick} disabled={disabled} title={title} className={buttonClass(tone)}>{children}</button>;
}

/** A horizontal lifecycle: each step is done, current, or still ahead. `failed` marks the current step as the problem. */
export function Stepper({ steps, current, failed = false }: { steps: { label: string; detail?: ReactNode }[]; current: number; failed?: boolean }) {
  return (
    <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Incident lifecycle">
      {steps.map((s, i) => {
        const state = i < current ? "done" : i === current ? (failed ? "failed" : "current") : "todo";
        const bar = { done: "bg-emerald-500", current: "bg-indigo-500", failed: "bg-red-500", todo: "bg-slate-200" }[state];
        const text = { done: "text-slate-700", current: "text-slate-900", failed: "text-red-700", todo: "text-slate-400" }[state];
        return (
          <li key={s.label} aria-current={state === "current" ? "step" : undefined} data-state={state}>
            <div className={`h-1 rounded-full ${bar}`} />
            <div className={`mt-1.5 text-xs font-medium ${text}`}>{s.label}</div>
            {s.detail && <div className="hidden truncate text-2xs text-slate-500 sm:block">{s.detail}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export const KeyValue = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="divide-y divide-slate-100">
    {rows.map(([k, v]) => (
      <div key={k} className="grid grid-cols-[110px_1fr] gap-2 py-1.5"><dt className="text-slate-500">{k}</dt><dd className="min-w-0 break-words text-slate-800">{v}</dd></div>
    ))}
  </dl>
);

export const LogBox = ({ lines, empty = "No log lines in this window." }: { lines: { key: string; level?: string; text: string }[]; empty?: string }) => (
  <div className="max-h-64 overflow-auto rounded border border-slate-200 bg-slate-50 p-2 font-mono text-[12px] leading-5">
    {lines.length === 0 ? <div className="text-slate-500">{empty}</div> : lines.map((l) => (
      <div key={l.key} className={l.level === "ERROR" ? "text-red-700" : l.level === "WARNING" ? "text-amber-700" : "text-slate-600"}><span className="mr-1.5 font-semibold">{l.level ?? "INFO"}</span>{l.text}</div>
    ))}
  </div>
);
