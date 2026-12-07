import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Diagnosis, Incident, Proposal, RecoveryAction, TimelineEvent, ToolExecution } from "../api/types";
import { SiteLogo } from "./icons";
import { Badge, SeverityBadge, StatusBadge, ago, fmtTime, label } from "./ui";

const EVENT_TONE: Record<string, string> = {
  incident_created: "bg-blue-500", status_changed: "bg-slate-400", diagnosis: "bg-violet-500", proposal_created: "bg-amber-500",
  proposal_approved: "bg-emerald-500", proposal_rejected: "bg-red-500", proposal_blocked: "bg-red-500", verification_passed: "bg-emerald-500",
  verification_failed: "bg-red-500", recovery_error: "bg-red-500", recovery_escalated: "bg-orange-500",
};

export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="relative ml-1.5 border-l border-slate-200" aria-label="Incident timeline">
      {events.map((e) => (
        <li key={e.id} className="relative mb-3.5 ml-4 last:mb-0">
          <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${EVENT_TONE[e.type] ?? "bg-slate-400"}`} />
          <div className="text-2xs text-slate-500">{fmtTime(e.created_at)} · {label(e.type)}</div>
          <div className="text-slate-800">{e.message}</div>
        </li>
      ))}
    </ol>
  );
}

/** Where an incident is in detect → investigate → approve → recover → verify, derived from real status and records. */
export const LIFECYCLE = [
  { label: "Detected" }, { label: "Investigated" }, { label: "Approved" }, { label: "Recovered" }, { label: "Verified" },
];
export function lifecycle(i: Pick<Incident, "status">, actions: RecoveryAction[] = [], proposals: Proposal[] = []): { current: number; failed: boolean } {
  switch (i.status) {
    case "open": case "investigating": return { current: 1, failed: false };
    case "awaiting_approval": return { current: 2, failed: false };
    case "recovering": return { current: 3, failed: false };
    case "resolved": return { current: LIFECYCLE.length, failed: false };
    default: {
      // Failed: point at the step that actually broke.
      if (actions.some((a) => a.verification && !a.verification.passed)) return { current: 4, failed: true };
      if (actions.length) return { current: 3, failed: true };
      if (proposals.some((p) => p.status === "rejected")) return { current: 2, failed: true };
      return { current: 1, failed: true };
    }
  }
}

export function VerificationChecks({ action }: { action: RecoveryAction }) {
  const v = action.verification;
  if (!v) return <div className="text-xs text-slate-500">{action.error ? `No verification (error: ${action.error})` : "Verification not run yet"}</div>;
  return (
    <div data-testid="verification">
      <div className={`mb-2 text-[13px] font-medium ${v.passed ? "text-emerald-700" : "text-red-700"}`}>
        {v.passed ? "Verification passed" : "Verification failed"} <span className="font-normal text-slate-500">· {v.attempts} attempt(s), {v.duration_seconds}s</span>
      </div>
      <div className="overflow-x-auto rounded border border-slate-200">
        <table>
          <thead><tr><th>Check</th><th>Observed</th><th>Threshold</th><th>Result</th></tr></thead>
          <tbody>
            {v.checks.map((c) => (
              <tr key={c.name}>
                <td>{label(c.name)}<div className="text-2xs text-slate-500">{c.detail}</div></td>
                <td className="mono">{JSON.stringify(c.observed)}</td>
                <td className="mono">{JSON.stringify(c.threshold)}</td>
                <td><Badge text={c.passed ? "pass" : "fail"} tone={c.passed ? "green" : "red"} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TOOL_LABEL: Record<string, string> = {
  get_service_metrics: "Query Prometheus metrics", get_recent_logs: "Search Loki logs", get_kubernetes_pods: "Inspect Kubernetes pods",
  get_deployment_history: "Read rollout history", get_deployment_status: "Read deployment status", propose_recovery: "Propose recovery action",
  get_service_health: "Probe service health", query_prometheus: "Query Prometheus metrics", get_alerts: "Read alerts",
};

/** The agent's tool calls as ordered steps, each with its real output available on demand. */
export function ToolCalls({ calls }: { calls: ToolExecution[] }) {
  return (
    <ol className="divide-y divide-slate-100" aria-label="Investigation steps">
      {calls.map((t, n) => (
        <li key={t.id} className="py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-2xs font-semibold text-slate-600">{n + 1}</span>
            <span className="font-medium text-slate-800">{TOOL_LABEL[t.tool_name] ?? label(t.tool_name)}</span>
            <span className="mono text-slate-500">{t.tool_name}</span>
            <Badge text={t.status} tone={t.status === "ok" ? "green" : "red"} />
            <span className="ml-auto text-2xs text-slate-500">{t.duration_ms.toFixed(0)} ms</span>
          </div>
          <div className="ml-8 mt-0.5 text-slate-600">{t.error ?? summarize(t.output)}</div>
          {(t.output || t.input) && (
            <details className="ml-8 mt-1">
              <summary className="cursor-pointer text-2xs text-slate-500 hover:text-slate-700">Raw input and output</summary>
              <pre className="mt-1 max-h-48 overflow-auto rounded border border-slate-200 bg-slate-50 p-2 text-[11px]">{JSON.stringify({ input: t.input, output: t.output }, null, 2)}</pre>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}

function summarize(o: Record<string, any> | null): string {
  if (!o) return "";
  if (o.entries) return `${o.count} log lines returned`;
  if (o.pods) return `${o.pods.length} pod(s) inspected`;
  if (o.revisions) return `${o.revisions.length} revision(s) found`;
  if (o.proposal_id) return `proposal ${String(o.proposal_id).slice(0, 8)} (${o.status})`;
  if (o.error_ratio !== undefined) return `error ratio ${o.error_ratio == null ? "n/a" : (o.error_ratio * 100).toFixed(1) + "%"}`;
  return Object.keys(o).slice(0, 4).join(", ");
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div><h3 className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>{children}</div>
);

export function EvidenceList({ evidence }: { evidence: Diagnosis["evidence"] }) {
  return (
    <ul className="divide-y divide-slate-100 rounded border border-slate-200">
      {evidence.map((e) => (
        <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2">
          <span className="mono rounded bg-slate-100 px-1.5 text-slate-600">{e.id}</span>
          <Badge text={e.source} dot={false} />
          <span className="min-w-0 flex-1 basis-60 text-slate-800">{e.summary}</span>
        </li>
      ))}
    </ul>
  );
}

export function DiagnosisView({ d }: { d: Diagnosis }) {
  return (
    <div className="space-y-4" data-testid="diagnosis">
      <div>
        <div className="text-[14px] text-slate-900">{d.incident_summary}</div>
        <div className="mt-1 text-xs text-slate-500">
          Analysis mode: <b className="font-medium text-slate-700">{d.analysis_mode}</b>{d.fallback_reason ? ` (${d.fallback_reason})` : ""} · confidence <b className="font-medium text-slate-700">{d.confidence}</b>
        </div>
      </div>
      <Section title="Observed symptoms"><ul className="list-disc space-y-0.5 pl-5">{d.observed_symptoms.map((s) => <li key={s}>{s}</li>)}</ul></Section>
      <Section title="Evidence collected by tools"><EvidenceList evidence={d.evidence} /></Section>
      <Section title="Diagnosis">
        <div className="flex items-start gap-2">
          <Badge text={d.root_cause.confirmed ? "confirmed" : "hypothesis"} tone={d.root_cause.confirmed ? "green" : "amber"} />
          <span className="text-slate-900">{d.root_cause.description}</span>
        </div>
        <div className="mt-1 text-xs text-slate-500">Cites: {d.root_cause.evidence_refs.join(", ") || "no evidence"}</div>
        {d.hypotheses.length > 0 && <ul className="mt-2 list-disc pl-5 text-slate-600">{d.hypotheses.map((h) => <li key={h}>Hypothesis: {h}</li>)}</ul>}
      </Section>
      <Section title="Proposed action">
        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div><span className="mono font-semibold text-slate-900">{d.recommended_action.action_type}</span> <span className="mono text-slate-500">{JSON.stringify(d.recommended_action.parameters)}</span></div>
          <div className="mt-1 text-slate-600">{d.recommended_action.rationale}</div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">Risk <Badge text={d.risk_assessment.level} tone={d.risk_assessment.level === "high" ? "red" : d.risk_assessment.level === "medium" ? "amber" : "green"} /></div>
          <ul className="mt-1 list-disc pl-5 text-slate-600">{d.risk_assessment.factors.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
      </Section>
      <Section title="Verification criteria"><pre className="overflow-x-auto rounded border border-slate-200 bg-slate-50 p-2 text-[11px]">{JSON.stringify(d.verification_criteria, null, 2)}</pre></Section>
      {d.data_gaps.length > 0 && (
        <Section title="Data gaps (tools that failed, nothing was invented)">
          <ul className="list-disc pl-5 text-amber-800">{d.data_gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </Section>
      )}
    </div>
  );
}

export const ServiceTag = ({ service }: { service: string }) => (
  <span className="inline-flex items-center gap-1.5 text-slate-700"><SiteLogo name={service} size={16} />{service}</span>
);

export function IncidentRow({ i }: { i: { id: string; title: string; service: string; severity: string; status: string; created_at: string } }) {
  return (
    <tr>
      <td className="max-w-[28rem]"><Link className="font-medium text-slate-900 hover:text-indigo-600" to={`/incidents/${i.id}`}>{i.title}</Link><div className="mono text-slate-400">{i.id.slice(0, 8)}</div></td>
      <td><ServiceTag service={i.service} /></td>
      <td><SeverityBadge severity={i.severity} /></td>
      <td><StatusBadge status={i.status} /></td>
      <td className="whitespace-nowrap text-xs text-slate-500" title={fmtTime(i.created_at)}>{ago(i.created_at)}</td>
    </tr>
  );
}
export const INCIDENT_HEAD = <tr><th>Incident</th><th>Service</th><th>Severity</th><th>Status</th><th>Detected</th></tr>;
