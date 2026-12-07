import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { IS_DEMO, errorMessage, get, post } from "../api/client";
import type { Proposal, RecoveryAction, Website, WebsiteDetail } from "../api/types";
import { useAsync } from "../api/useAsync";
import { LIFECYCLE, VerificationChecks, EvidenceList, lifecycle } from "../components/domain";
import { Icon, SiteLogo } from "../components/icons";
import ProposalCard from "../components/ProposalCard";
import { Async, Badge, Button, Card, EmptyState, ErrorState, HealthBadge, IncidentLink, LogBox, PageHeader, SeverityBadge, Stat, StatStrip, StatusBadge, Stepper, ago, buttonClass, fmtMs, fmtPct, fmtTime } from "../components/ui";

const GENERIC_SCENARIOS = [
  { id: "failed_deployment", label: "Bad deployment (HTTP 500)", description: "Roll out a faulty release that fails requests." },
  { id: "high_latency", label: "High API latency", description: "Slow every request down." },
  { id: "unhealthy_instances", label: "Unhealthy service instance", description: "Make readiness checks fail." },
  { id: "high_error_rate", label: "High error rate", description: "Return errors on a share of requests." },
  { id: "database_timeout", label: "Database connection timeout", description: "Time out database calls." },
];
const perSecond = (v: number | null | undefined) => (v == null ? "n/a" : `${v.toFixed(1)}/s`);
const needsAttention = (w: Website) => w.status !== "healthy" || !!w.active_incident;

export default function Websites() {
  const sites = useAsync(() => get<{ websites: Website[] }>("/websites"), [], 5000);
  return (
    <div className="space-y-4">
      <PageHeader title="Demo Websites" subtitle="Three applications monitored by AgentOps. Health and metrics come from Prometheus; incidents come from real alerts." />
      <Async state={sites}>
        {(d) => {
          const bad = d.websites.filter(needsAttention);
          return (
            <>
              <div role="status" className={`flex items-center gap-2 rounded-md border px-3 py-2 ${bad.length ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                <span className={`h-2 w-2 rounded-full ${bad.length ? "bg-red-500" : "bg-emerald-500"}`} />
                {bad.length ? <>Needs attention: <b>{bad.map((w) => w.title).join(", ")}</b></> : "All demo websites are healthy"}
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                {d.websites.map((w) => {
                  const last = w.active_incident ?? w.recent_incidents[0];
                  return (
                    <section key={w.name} data-testid={`site-${w.name}`} className={`flex flex-col rounded-md border bg-white ${needsAttention(w) ? "border-red-300 ring-1 ring-red-100" : "border-slate-200"}`}>
                      <div className="flex items-start gap-3 p-4">
                        <SiteLogo name={w.name} size={36} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2"><h2 className="text-[14px] font-semibold text-slate-900">{w.title}</h2><HealthBadge status={w.status} /></div>
                          <p className="mt-0.5 text-slate-600">{w.description}</p>
                        </div>
                      </div>
                      <dl className="grid grid-cols-3 divide-x divide-slate-100 border-y border-slate-100 bg-slate-50/60 text-center">
                        {([["Response (p95)", fmtMs(w.metrics.p95_latency_seconds)], ["Error rate", fmtPct(w.metrics.error_ratio)], ["Requests", perSecond(w.metrics.request_rate_per_s)]] as const).map(([k, v]) => (
                          <div key={k} className="px-2 py-2.5"><dt className="text-2xs text-slate-500">{k}</dt><dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-900">{v}</dd></div>
                        ))}
                      </dl>
                      <div className="flex-1 space-y-1 p-4">
                        <div className="text-2xs font-semibold uppercase tracking-wide text-slate-500">{w.active_incident ? "Active incident" : "Last incident"}</div>
                        {last ? (
                          <div className="space-y-1">
                            <IncidentLink id={last.id}>{last.title}</IncidentLink>
                            <div className="flex flex-wrap items-center gap-2"><SeverityBadge severity={last.severity} /><StatusBadge status={last.status} /><span className="text-2xs text-slate-500">{ago(last.created_at)}</span></div>
                          </div>
                        ) : <div className="text-slate-500">None recorded</div>}
                      </div>
                      <div className="flex flex-wrap gap-2 border-t border-slate-100 p-3">
                        {!IS_DEMO && <a className={buttonClass("default")} href={w.url} target="_blank" rel="noreferrer">Open website <Icon name="external" size={13} /></a>}
                        <Link className={buttonClass("default")} to={`/incidents?service=${w.name}`}>View incidents</Link>
                        <Link className={`${buttonClass("primary")} ml-auto`} to={`/websites/${w.name}`}>Manage</Link>
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          );
        }}
      </Async>
    </div>
  );
}

interface Logs { count: number; entries: { ts_ns: string; level?: string; message?: string; raw: string }[] }

export function WebsiteDetailPage() {
  const { name = "" } = useParams();
  const site = useAsync(() => get<WebsiteDetail>(`/websites/${name}`), [name], 4000);
  const logs = useAsync(() => get<Logs>(`/logs?service=${name}&level=ERROR&level=WARNING`, { minutes: 10, limit: 30 }), [name], 6000);
  const pendingId = site.data?.pending_proposal_id ?? null;
  const proposal = useAsync(async () => (pendingId ? get<Proposal>(`/recovery/proposals/${pendingId}`) : null), [pendingId], 4000);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, path: string, okText: string, timeout?: number) {
    setBusy(key);
    setNote(null);
    try { await post(path, undefined, timeout); setNote({ ok: true, text: okText }); } catch (e) { setNote({ ok: false, text: errorMessage(e) }); } finally { setBusy(null); site.reload(); }
  }

  return (
    <div className="space-y-4">
      <Link to="/websites" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600"><Icon name="back" size={12} />Demo Websites</Link>
      <Async state={site}>
        {(w) => {
          const incident = w.active_incident ?? w.recent_incidents[0] ?? null;
          const scenarios = w.scenarios?.length ? w.scenarios : GENERIC_SCENARIOS;
          const flow = incident ? lifecycle(incident, w.recovery ? [w.recovery as unknown as RecoveryAction] : [], proposal.data ? [proposal.data] : []) : null;
          return (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <SiteLogo name={w.name} size={40} />
                <div><div className="flex items-center gap-2"><h1 className="text-lg font-semibold text-slate-900">{w.title}</h1><HealthBadge status={w.status} /></div>
                  <div className="text-slate-500">service <span className="mono">{w.name}</span> · {w.description}</div></div>
                <div className="ml-auto flex gap-2">
                  {!IS_DEMO && <a className={buttonClass("primary")} href={w.url} target="_blank" rel="noreferrer">Open website <Icon name="external" size={13} /></a>}
                  <Link className={buttonClass("default")} to={`/incidents?service=${w.name}`}>View incidents</Link>
                </div>
              </div>

              <StatStrip cols="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
                <Stat label="Error rate" value={fmtPct(w.metrics.error_ratio)} tone={(w.metrics.error_ratio ?? 0) > 0.2 ? "bad" : undefined} />
                <Stat label="p95 latency" value={fmtMs(w.metrics.p95_latency_seconds)} tone={(w.metrics.p95_latency_seconds ?? 0) > 1 ? "bad" : undefined} />
                <Stat label="Requests" value={perSecond(w.metrics.request_rate_per_s)} />
                <Stat label="DB timeouts" value={perSecond(w.metrics.db_timeouts_per_s)} />
                <Stat label="Pods ready" value={w.health.kubernetes.error ? "n/a" : `${w.health.kubernetes.pods_ready}/${w.health.kubernetes.pods_total}`} />
                <Stat label="Version" value={w.metrics.versions?.join(", ") || "n/a"} />
              </StatStrip>
              {w.metrics.error && <ErrorState message={`Metrics unavailable: ${w.metrics.error.message}`} />}

              <div className="grid gap-4 xl:grid-cols-3">
                <Card title="Live website" className="xl:col-span-2" right={!IS_DEMO && <a className="font-medium text-indigo-600" href={w.url} target="_blank" rel="noreferrer">Open in new tab</a>}>
                  {IS_DEMO ? <EmptyState title="The interactive website runs with the local stack" hint={w.url} />
                    : <iframe title={`${w.title} website`} src={w.url} className="h-[30rem] w-full rounded border border-slate-200 bg-white" sandbox="allow-scripts allow-same-origin allow-forms" />}
                </Card>
                <Card title="Failure simulator" flush>
                  <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">Injects a real failure into {w.title} only. Detection is left to Prometheus and Alertmanager.</p>
                  <ul className="divide-y divide-slate-100">
                    {scenarios.map((s) => (
                      <li key={s.id} data-testid={`scenario-${s.id}`} className="flex items-center gap-3 px-4 py-2.5">
                        <div className="min-w-0 flex-1"><div className="font-medium text-slate-800">{s.label}</div><div className="text-xs text-slate-500">{s.description}</div></div>
                        <Button disabled={IS_DEMO || busy !== null} onClick={() => run(s.id, `/simulations/${s.id}?service=${w.name}`, w.active_incident
                          ? `${s.label} injected. ${w.title} already has an active incident, so new alerts attach to it.`
                          : `${s.label} injected. An incident appears below only when Prometheus actually raises an alert, usually within a minute or two.`)}>{busy === s.id ? "Injecting..." : "Trigger"}</Button>
                      </li>
                    ))}
                  </ul>
                  <div className="space-y-2 border-t border-slate-100 p-3">
                    <Button tone="success" disabled={IS_DEMO || busy !== null} onClick={() => run("reset", `/simulations/reset?service=${w.name}`, `${w.title} reset to normal behaviour.`, 180000)}>{busy === "reset" ? "Working..." : "Reset to normal"}</Button>
                    {IS_DEMO && <div className="text-xs text-slate-500">Triggering failures needs the local stack.</div>}
                    {note && <div role="status" className={`text-xs ${note.ok ? "text-emerald-700" : "text-red-700"}`}>{note.text}</div>}
                  </div>
                </Card>
              </div>

              <Card title={w.active_incident ? "Active incident" : "Latest incident"}>
                {!incident || !flow ? <EmptyState title="No incidents" hint={`Nothing has been detected for ${w.title}.`} /> : (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[14px]"><IncidentLink id={incident.id}>{incident.title}</IncidentLink><SeverityBadge severity={incident.severity} /><StatusBadge status={incident.status} /></div>
                      <div className="text-xs text-slate-500">Website {w.title} · service {incident.service} · detected {fmtTime(incident.created_at)}{incident.resolved_at ? ` · resolved ${fmtTime(incident.resolved_at)}` : ""}</div>
                    </div>
                    <Stepper steps={LIFECYCLE} current={flow.current} failed={flow.failed} />
                  </div>
                )}
              </Card>

              {w.investigation && (
                <Card title="Investigation" right={<Link className="font-medium text-indigo-600" to={`/investigations/${w.investigation.execution_id}`}>Full investigation</Link>}>
                  <div className="space-y-3">
                    <div>{w.investigation.summary}</div>
                    <div><span className="text-slate-500">Diagnosis: </span>{w.investigation.root_cause}</div>
                    <div><span className="text-slate-500">Recommended action: </span><span className="mono font-semibold">{w.investigation.recommended_action}</span> · confidence {w.investigation.confidence} · {w.investigation.mode}</div>
                    <details>
                      <summary className="cursor-pointer text-xs text-slate-500">Evidence ({w.investigation.evidence.length})</summary>
                      <div className="mt-2"><EvidenceList evidence={w.investigation.evidence as never} /></div>
                    </details>
                  </div>
                </Card>
              )}

              {proposal.data && proposal.data.id === w.pending_proposal_id && (
                <div>
                  <div className="mb-2 flex items-center gap-2 font-semibold text-amber-800"><Badge text="approval required" tone="amber" />This action will not run until you approve it</div>
                  <ProposalCard p={proposal.data} incident={incident ?? undefined} onDecided={() => { site.reload(); proposal.reload(); }} />
                </div>
              )}

              {w.recovery && (
                <Card title="Recovery and verification" right={<IncidentLink id={w.recovery.incident_id}>incident</IncidentLink>}>
                  <div className="mb-2 flex items-center gap-2"><span className="mono font-semibold">{w.recovery.action_type}</span><Badge text={w.recovery.status} tone={w.recovery.status === "succeeded" ? "green" : w.recovery.status === "failed" ? "red" : "indigo"} /></div>
                  <VerificationChecks action={w.recovery as unknown as RecoveryAction} />
                </Card>
              )}

              <Card title="Errors and warnings (Loki, last 10 minutes)">
                {logs.error && !logs.data ? <ErrorState message={logs.error} onRetry={logs.reload} /> : (
                  <Async state={logs} empty={(d) => d.entries.length === 0}>
                    {(d) => <LogBox lines={d.entries.map((e) => ({ key: e.ts_ns, level: e.level, text: e.message ?? e.raw }))} />}
                  </Async>
                )}
              </Card>
            </>
          );
        }}
      </Async>
    </div>
  );
}
