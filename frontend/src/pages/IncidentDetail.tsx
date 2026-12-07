import { ReactNode, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { errorMessage, get, post } from "../api/client";
import type { AgentExecution, AgentExecutionDetail, IncidentDetail as Detail, Page, Proposal, RecoveryAction } from "../api/types";
import { useAsync } from "../api/useAsync";
import { EvidenceList, LIFECYCLE, ServiceTag, Timeline, VerificationChecks, lifecycle } from "../components/domain";
import { Icon } from "../components/icons";
import ProposalCard from "../components/ProposalCard";
import { Async, Badge, Button, Card, EmptyState, KeyValue, LogBox, SeverityBadge, StatusBadge, Stepper, fmtMs, fmtPct, fmtSeconds, fmtTime } from "../components/ui";

const WEBSITE_TITLES: Record<string, string> = { shopflow: "ShopFlow", payflow: "PayFlow", bookease: "BookEase" };
interface Metrics { error_ratio: number | null; p95_latency_seconds: number | null; request_rate_per_s: number | null; healthy_instances: number | null; unhealthy_instances: number | null; versions: string[] }
interface Logs { count: number; entries: { ts_ns: string; level?: string; message?: string; raw: string }[] }

/** Side panels fail quietly: the incident itself must stay readable when one telemetry source is down. */
const Soft = ({ error }: { error: string }) => <div className="text-xs text-slate-500">Unavailable: {error}</div>;

export default function IncidentDetail() {
  const { id = "" } = useParams();
  const incident = useAsync(() => get<Detail>(`/incidents/${id}`), [id], 4000);
  const executions = useAsync(() => get<Page<AgentExecution>>("/agent/executions", { incident_id: id }), [id], 4000);
  const proposals = useAsync(() => get<Page<Proposal>>("/recovery/proposals", { incident_id: id }), [id], 4000);
  const actions = useAsync(() => get<Page<RecoveryAction>>("/recovery/actions", { incident_id: id }), [id], 4000);
  const service = incident.data?.service;
  const latestId = [...(executions.data?.items ?? [])].sort((a, b) => b.started_at.localeCompare(a.started_at))[0]?.id;
  const latest = useAsync(async () => (latestId ? get<AgentExecutionDetail>(`/agent/executions/${latestId}`) : null), [latestId], 0);
  const metrics = useAsync(async () => (service ? get<Metrics>("/service/metrics", { window: "1m", service }) : null), [service], 5000);
  const logs = useAsync(async () => (service ? get<Logs>(`/logs?service=${service}&level=ERROR&level=WARNING`, { minutes: 15, limit: 25 }) : null), [service], 6000);
  const [msg, setMsg] = useState<string | null>(null);

  async function reinvestigate() {
    try { await post(`/incidents/${id}/investigate`); setMsg("Investigation queued"); incident.reload(); } catch (e) { setMsg(errorMessage(e)); }
  }
  function refresh() { incident.reload(); proposals.reload(); actions.reload(); executions.reload(); }

  return (
    <div className="space-y-4">
      <Link to="/incidents" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600"><Icon name="back" size={12} />Incidents</Link>
      <Async state={incident}>
        {(i) => {
          const flow = lifecycle(i, actions.data?.items ?? [], proposals.data?.items ?? []);
          const open = proposals.data?.items.find((p) => p.status === "pending_approval");
          const duration = i.resolved_at ? (Date.parse(i.resolved_at) - Date.parse(i.created_at)) / 1000 : null;
          const diagnosis = latest.data?.diagnosis;
          return (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <h1 className="text-lg font-semibold leading-snug text-slate-900">{i.title}</h1>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <SeverityBadge severity={i.severity} /><StatusBadge status={i.status} />
                    <ServiceTag service={i.service} />
                    <span className="text-slate-500">Detected {fmtTime(i.created_at)}</span>
                  </div>
                </div>
                {(i.status === "open" || i.status === "failed") && <Button onClick={reinvestigate}>Re-investigate</Button>}
              </div>
              {msg && <div role="status" className="text-xs text-slate-600">{msg}</div>}

              <Card title="Lifecycle"><Stepper steps={LIFECYCLE.map((s, n) => ({ ...s, detail: [i.created_at, i.investigation_finished_at, null, i.recovery_started_at, i.resolved_at][n] ? fmtTime([i.created_at, i.investigation_finished_at, null, i.recovery_started_at, i.resolved_at][n]) : undefined }))} current={flow.current} failed={flow.failed} /></Card>

              {open && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                  <Badge text="approval required" tone="amber" />The proposed <span className="mono font-semibold">{open.action_type}</span> will not run until a person approves it below.
                </div>
              )}

              <div className="grid gap-4 xl:grid-cols-3">
                <div className="space-y-4 xl:col-span-2">
                  <Card title="What happened">
                    <p className="text-[14px] text-slate-900">{i.summary}</p>
                    {i.alerts.length > 0 && <div className="mt-2 text-xs text-slate-500">Raised by {i.alerts.map((a) => a.alert_name).filter((v, n, all) => all.indexOf(v) === n).join(", ")} via Prometheus and Alertmanager.</div>}
                    {i.resolution && (
                      <dl className="mt-3 grid gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
                        <div><dt className="text-2xs uppercase text-slate-500">Outcome</dt><dd>{i.resolution.outcome}</dd></div>
                        {i.resolution.action && <div><dt className="text-2xs uppercase text-slate-500">Action</dt><dd className="mono">{i.resolution.action}</dd></div>}
                        {i.resolution.verification && <div><dt className="text-2xs uppercase text-slate-500">Verification</dt><dd>{i.resolution.verification}</dd></div>}
                        {i.resolution.reason && <div><dt className="text-2xs uppercase text-slate-500">Reason</dt><dd>{i.resolution.reason}</dd></div>}
                        {i.resolution.recovery_duration_seconds != null && <div><dt className="text-2xs uppercase text-slate-500">Recovery duration</dt><dd>{fmtSeconds(i.resolution.recovery_duration_seconds)}</dd></div>}
                      </dl>
                    )}
                  </Card>

                  <Card title="Diagnosis and evidence" right={latestId && <Link className="font-medium text-indigo-600" to={`/investigations/${latestId}`}>Full investigation</Link>}>
                    {executions.data && executions.data.items.length === 0 ? <EmptyState title="Not investigated yet" hint="The agent starts as soon as the incident is created." />
                      : latest.error ? <Soft error={latest.error} />
                      : !diagnosis ? <div className="text-slate-500">{latest.loading ? "Loading investigation..." : `No diagnosis yet (current step: ${latest.data?.current_node ?? "starting"}).`}</div> : (
                        <div className="space-y-3">
                          <div><span className="text-slate-500">Diagnosis: </span><span className="font-medium text-slate-900">{diagnosis.root_cause.description}</span> <Badge text={diagnosis.root_cause.confirmed ? "confirmed" : "hypothesis"} tone={diagnosis.root_cause.confirmed ? "green" : "amber"} /></div>
                          <EvidenceList evidence={diagnosis.evidence} />
                          <div className="rounded border border-slate-200 bg-slate-50 p-3">
                            <div className="text-2xs font-semibold uppercase text-slate-500">Recommended action</div>
                            <div className="mt-0.5"><span className="mono font-semibold">{diagnosis.recommended_action.action_type}</span> · confidence {diagnosis.confidence} · risk {diagnosis.risk_assessment.level}</div>
                            <div className="text-slate-600">{diagnosis.recommended_action.rationale}</div>
                          </div>
                          {diagnosis.data_gaps.length > 0 && <div className="text-xs text-amber-800">Data gaps: {diagnosis.data_gaps.join("; ")}</div>}
                        </div>
                      )}
                  </Card>

                  <Card title="Recovery proposals and approval" flush>
                    <div className="p-4">
                      <Async state={proposals} empty={(d) => d.items.length === 0}>
                        {(d) => <div className="space-y-3">{d.items.map((p) => <ProposalCard key={p.id} p={p} incident={i} action={actions.data?.items.find((a) => a.proposal_id === p.id)} onDecided={refresh} />)}</div>}
                      </Async>
                    </div>
                  </Card>

                  <Card title="Recovery result and verification">
                    <Async state={actions} empty={(d) => d.items.length === 0}>
                      {(d) => d.items.length ? (
                        <div className="space-y-4">{d.items.map((a) => (
                          <div key={a.id} className="rounded border border-slate-200 p-3">
                            <div className="mb-2 flex flex-wrap items-center gap-2"><span className="mono font-semibold">{a.action_type}</span><Badge text={a.status} tone={a.status === "succeeded" ? "green" : a.status === "failed" ? "red" : "indigo"} />
                              <span className="text-xs text-slate-500">{fmtTime(a.started_at)} · {fmtSeconds(a.duration_ms != null ? a.duration_ms / 1000 : null)}</span></div>
                            {a.pre_state && <div className="mb-2 text-xs text-slate-600">Before: {a.pre_state.version} (rev {a.pre_state.revision}) → After: {a.post_state?.version ?? "?"} (rev {a.post_state?.revision ?? "?"})</div>}
                            <VerificationChecks action={a} />
                          </div>))}</div>
                      ) : <EmptyState title="No recovery actions executed" />}
                    </Async>
                  </Card>
                </div>

                <div className="space-y-4">
                  <Card title="Details">
                    <KeyValue rows={[
                      ["Service", i.service],
                      ["Website", WEBSITE_TITLES[i.service] ? <Link className="font-medium text-indigo-600" to={`/websites/${i.service}`}>{WEBSITE_TITLES[i.service]}</Link> : "API service"],
                      ["Detected", fmtTime(i.created_at)],
                      ["Investigated", fmtTime(i.investigation_finished_at)],
                      ["Recovery started", fmtTime(i.recovery_started_at)],
                      ["Resolved", fmtTime(i.resolved_at)],
                      ["Time to resolve", duration != null ? fmtSeconds(duration) : "In progress"],
                    ] as [string, ReactNode][]} />
                  </Card>
                  <Card title="Service metrics now" right="Prometheus, 1m">
                    {metrics.error && !metrics.data ? <Soft error={metrics.error} /> : metrics.data ? (
                      <KeyValue rows={[["Error rate", fmtPct(metrics.data.error_ratio)], ["p95 latency", fmtMs(metrics.data.p95_latency_seconds)], ["Requests", metrics.data.request_rate_per_s == null ? "n/a" : `${metrics.data.request_rate_per_s.toFixed(1)}/s`], ["Healthy / unhealthy", `${metrics.data.healthy_instances ?? "n/a"} / ${metrics.data.unhealthy_instances ?? "n/a"}`], ["Version", (metrics.data.versions ?? []).join(", ") || "n/a"]]} />
                    ) : <div className="text-slate-500">Loading...</div>}
                  </Card>
                  <Card title="Relevant logs" right="Loki, errors and warnings">
                    {logs.error && !logs.data ? <Soft error={logs.error} /> : <LogBox empty="No errors or warnings in the last 15 minutes." lines={(logs.data?.entries ?? []).map((e) => ({ key: e.ts_ns, level: e.level, text: e.message ?? e.raw }))} />}
                  </Card>
                  <Card title="Alerts" flush>
                    <table className="table-flush"><thead><tr><th>Alert</th><th>State</th><th>Since</th></tr></thead>
                      <tbody>{i.alerts.map((a) => <tr key={a.id}><td>{a.alert_name}<div className="text-2xs text-slate-500">{a.annotations.summary}</div></td><td><Badge text={a.status} tone={a.status === "firing" ? "red" : "green"} /></td><td className="whitespace-nowrap text-xs">{fmtTime(a.starts_at)}</td></tr>)}</tbody></table>
                  </Card>
                  <Card title="Investigation history">
                    <Async state={executions} empty={(d) => d.items.length === 0}>
                      {(d) => <ul className="space-y-1">{d.items.map((e) => <li key={e.id}><Link className="font-medium text-indigo-600" to={`/investigations/${e.id}`}>{fmtTime(e.started_at)}</Link> · {e.mode} · {e.status}</li>)}</ul>}
                    </Async>
                  </Card>
                </div>
              </div>

              <Card title="Investigation timeline"><Timeline events={i.timeline} /></Card>
            </>
          );
        }}
      </Async>
    </div>
  );
}
