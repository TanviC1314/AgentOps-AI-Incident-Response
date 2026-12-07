import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { get } from "../api/client";
import type { AuditLog, Incident, Overview as OverviewT, Page, SystemSettings, Website } from "../api/types";
import { useAsync } from "../api/useAsync";
import { INCIDENT_HEAD, IncidentRow } from "../components/domain";
import { SiteLogo } from "../components/icons";
import { Async, Card, EmptyState, HealthBadge, IncidentLink, PageHeader, Stat, StatStrip, ago, fmtMs, fmtPct, fmtSeconds, fmtTime, label } from "../components/ui";

const SEV_COLORS = { critical: "#dc2626", high: "#ea580c", medium: "#ca8a04", low: "#94a3b8" } as const;
const SEVERITIES = Object.keys(SEV_COLORS) as (keyof typeof SEV_COLORS)[];
const STATUS_ORDER: [string, string][] = [["open", "#3b82f6"], ["investigating", "#8b5cf6"], ["awaiting_approval", "#f59e0b"], ["recovering", "#6366f1"], ["resolved", "#10b981"], ["failed", "#ef4444"]];
const DAYS = 14;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function perDay(incidents: Incident[]) {
  const days = Array.from({ length: DAYS }, (_, n) => { const d = new Date(); d.setDate(d.getDate() - (DAYS - 1 - n)); return d; });
  const rows = days.map((d) => ({ key: dayKey(d), day: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }), critical: 0, high: 0, medium: 0, low: 0 }));
  for (const i of incidents) {
    const row = rows.find((r) => r.key === dayKey(new Date(i.created_at)));
    if (row && i.severity in SEV_COLORS) row[i.severity as keyof typeof SEV_COLORS] += 1;
  }
  return rows;
}

function humanAction(action: string) {
  const [area, verb] = (action ?? "").split(".");
  return verb ? `${label(area)} ${label(verb)}` : label(action);
}

export default function Overview() {
  const stats = useAsync(() => get<OverviewT>("/stats/overview"), [], 5000);
  const recent = useAsync(() => get<Page<Incident>>("/incidents", { page_size: 100 }), [], 5000);
  const sites = useAsync(() => get<{ websites: Website[] }>("/websites"), [], 5000);
  const settings = useAsync(() => get<SystemSettings>("/system/settings"), [], 0);
  const activity = useAsync(() => get<Page<AuditLog>>("/audit-logs", { page_size: 8 }), [], 6000);
  const chart = useMemo(() => perDay(recent.data?.items ?? []), [recent.data]);

  return (
    <div className="space-y-4">
      <PageHeader title="Overview" subtitle="Incidents detected by Prometheus, investigated by the agent and recovered with approval." />
      <Async state={stats}>
        {(s) => (
          <>
            <StatStrip cols="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Total incidents" value={s.total_incidents} />
              <Stat label="Active incidents" value={s.active_incidents} tone={s.active_incidents > 0 ? "bad" : undefined} />
              <Stat label="Resolved" value={s.resolved_incidents} hint={s.failed_incidents ? `${s.failed_incidents} failed` : undefined} />
              <Stat label="Recovery success rate" value={fmtPct(s.recovery_success_rate)} />
              <Stat label="Avg recovery" value={fmtSeconds(s.avg_recovery_seconds)} hint={`investigation ${fmtSeconds(s.avg_investigation_seconds)}`} />
              <Stat label="Monitored services" value={settings.data?.monitored_services?.length ?? sites.data?.websites?.length ?? "n/a"} />
            </StatStrip>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card title={`Incidents, last ${DAYS} days`} className="xl:col-span-2" right={<span className="flex gap-3">{SEVERITIES.map((k) => <span key={k} className="flex items-center gap-1 capitalize"><i className="h-2 w-2 rounded-sm" style={{ background: SEV_COLORS[k] }} />{k}</span>)}</span>}>
                {s.total_incidents === 0 ? <EmptyState title="No incidents yet" hint="Trigger a failure from Demo Websites; Prometheus will raise the alert." /> : (
                  <div className="h-56" role="img" aria-label="Incidents per day by severity">
                    <ResponsiveContainer>
                      <BarChart data={chart} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                        <CartesianGrid stroke="#eef0f3" vertical={false} />
                        <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} interval={1} />
                        <YAxis allowDecimals={false} stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip cursor={{ fill: "#f1f5f9" }} contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: "#e2e8f0" }} />
                        {SEVERITIES.map((k) => <Bar key={k} dataKey={k} stackId="a" fill={SEV_COLORS[k]} maxBarSize={28} />)}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
              <Card title="Incidents by status">
                {s.total_incidents === 0 ? <EmptyState title="No incidents yet" /> : (
                  <div>
                    <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Status distribution">
                      {STATUS_ORDER.map(([k, c]) => (s.by_status[k] ? <div key={k} style={{ width: `${(s.by_status[k] / s.total_incidents) * 100}%`, background: c }} /> : null))}
                    </div>
                    <ul className="mt-3 space-y-1.5">
                      {STATUS_ORDER.map(([k, c]) => (
                        <li key={k} className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: c }} /><span className="flex-1 capitalize text-slate-700">{label(k)}</span><span className="tabular-nums text-slate-900">{s.by_status[k] ?? 0}</span></li>
                      ))}
                    </ul>
                    <div className="mt-3 border-t border-slate-100 pt-3" data-testid="stat-Tool failure rate">
                      <div className="flex items-baseline justify-between"><span className="text-slate-500">Agent tool failure rate</span><b className="tabular-nums">{fmtPct(s.tool_failure_rate)}</b></div>
                      <div className="text-2xs text-slate-500">{s.tool_calls_total} tool calls across {s.agent_runs_total} investigations</div>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </Async>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Service health" className="xl:col-span-2" flush right={<Link className="font-medium text-indigo-600" to="/websites">Demo Websites</Link>}>
          <Async state={sites}>
            {(d) => (
              <div className="overflow-x-auto"><table className="table-flush">
                <thead><tr><th>Service</th><th>Health</th><th>Error rate</th><th>p95 latency</th><th>Active incident</th></tr></thead>
                <tbody>{(d.websites ?? []).map((w) => (
                  <tr key={w.name}>
                    <td><Link to={`/websites/${w.name}`} className="flex items-center gap-2 font-medium text-slate-900 hover:text-indigo-600"><SiteLogo name={w.name} size={22} />{w.title}</Link></td>
                    <td><HealthBadge status={w.status} /></td>
                    <td className="tabular-nums">{fmtPct(w.metrics.error_ratio)}</td>
                    <td className="tabular-nums">{fmtMs(w.metrics.p95_latency_seconds)}</td>
                    <td>{w.active_incident ? <IncidentLink id={w.active_incident.id}>{w.active_incident.title}</IncidentLink> : <span className="text-slate-400">None</span>}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </Async>
        </Card>
        <Card title="Recent activity" flush right={<Link className="font-medium text-indigo-600" to="/audit">Audit logs</Link>}>
          <Async state={activity} empty={(d) => d.items.length === 0}>
            {(d) => (
              <ul className="divide-y divide-slate-100">
                {d.items.map((a) => (
                  <li key={a.id} className="px-4 py-2">
                    <div className="flex items-baseline justify-between gap-2"><span className="font-medium capitalize text-slate-800">{humanAction(a.action)}</span><span className="shrink-0 text-2xs text-slate-500" title={fmtTime(a.created_at)}>{ago(a.created_at)}</span></div>
                    <div className="text-2xs text-slate-500">by {a.actor}{a.incident_id && <> · <IncidentLink id={a.incident_id} /></>}</div>
                  </li>))}
              </ul>
            )}
          </Async>
        </Card>
      </div>

      <Card title="Recent incidents" flush right={<Link className="font-medium text-indigo-600" to="/incidents">All incidents</Link>}>
        <Async state={recent} empty={(d) => d.items.length === 0}>
          {(d) => <div className="overflow-x-auto"><table className="table-flush"><thead>{INCIDENT_HEAD}</thead><tbody>{d.items.slice(0, 8).map((i) => <IncidentRow key={i.id} i={i} />)}</tbody></table></div>}
        </Async>
      </Card>
    </div>
  );
}
