import { useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage, get, post } from "../api/client";
import type { Pod } from "../api/types";
import { useAsync } from "../api/useAsync";
import { Async, Badge, Button, Card, ErrorState, LogBox, PageHeader, Stat, StatStrip, fmtMs, fmtPct } from "../components/ui";

interface Metrics { error_ratio: number | null; p95_latency_seconds: number | null; request_rate_per_s: number | null; active_requests: number | null; healthy_instances: number | null; unhealthy_instances: number | null; up: number | null; memory_bytes: number | null; cpu_cores: number | null; versions: string[]; window: string }
interface Health { healthy: boolean; probe: Record<string, { status_code: number | null }>; prometheus: Record<string, any>; kubernetes: Record<string, any> }
interface Logs { count: number; level_counts: Record<string, number>; entries: { ts_ns: string; level?: string; message?: string; version?: string; raw: string }[] }

const SERVICES = [["", "Default API service"], ["shopflow", "ShopFlow"], ["payflow", "PayFlow"], ["bookease", "BookEase"]];
const SCENARIOS: [string, string][] = [
  ["high_latency", "High latency"], ["high_error_rate", "High error rate"], ["unhealthy_instances", "Unhealthy instance"], ["database_timeout", "Database timeout"], ["failed_deployment", "Failed deployment (Kubernetes)"],
];

export default function SystemHealth() {
  const [service, setService] = useState("");
  const q = service ? { service } : {};
  const health = useAsync(() => get<Health>("/service/health", q), [service], 5000);
  const metrics = useAsync(() => get<Metrics>("/service/metrics", { window: "1m", ...q }), [service], 5000);
  const pods = useAsync(() => get<{ pods: Pod[] }>("/kubernetes/pods", q), [service], 5000);
  const logs = useAsync(() => get<Logs>("/logs", { minutes: 10, limit: 40, ...q }), [service], 7000);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(path: string, okText: string, timeout?: number) {
    setBusy(true);
    try { await post(path, undefined, timeout); setNote({ ok: true, text: okText }); } catch (e) { setNote({ ok: false, text: errorMessage(e) }); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="System health" subtitle="Live state of the monitored services, read from the probe, Prometheus, Kubernetes and Loki."
        actions={<label className="flex items-center gap-2 text-xs text-slate-500">Service
          <select aria-label="Service" className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800" value={service} onChange={(e) => { setService(e.target.value); setNote(null); }}>
            {SERVICES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></label>} />
      <Async state={health}>
        {(h) => (
          <StatStrip>
            <Stat label="Overall" value={h.healthy ? "Healthy" : "Unhealthy"} tone={h.healthy ? "good" : "bad"} />
            <Stat label="/ready probe" value={h.probe.ready?.status_code ?? "unreachable"} />
            <Stat label="Pods ready" value={h.kubernetes.error ? "n/a" : `${h.kubernetes.pods_ready}/${h.kubernetes.pods_total}`} hint={h.kubernetes.error?.message} />
            <Stat label="Prometheus up" value={h.prometheus.error ? "n/a" : String(h.prometheus.up)} hint={h.prometheus.error?.message} />
          </StatStrip>
        )}
      </Async>

      <Card title="Metrics" right="Prometheus, 1m window">
        <Async state={metrics}>
          {(m) => (
            <StatStrip cols="grid-cols-2 md:grid-cols-4">
              <Stat label="5xx error ratio" value={fmtPct(m.error_ratio)} /><Stat label="p95 latency" value={fmtMs(m.p95_latency_seconds)} />
              <Stat label="Request rate" value={m.request_rate_per_s == null ? "n/a" : `${m.request_rate_per_s.toFixed(1)}/s`} /><Stat label="Active requests" value={m.active_requests ?? "n/a"} />
              <Stat label="Memory" value={m.memory_bytes == null ? "n/a" : `${(m.memory_bytes / 1e6).toFixed(0)} MB`} /><Stat label="CPU" value={m.cpu_cores == null ? "n/a" : `${m.cpu_cores.toFixed(2)} cores`} />
              <Stat label="Deployed version(s)" value={m.versions.join(", ") || "n/a"} /><Stat label="Unhealthy instances" value={m.unhealthy_instances ?? "n/a"} />
            </StatStrip>
          )}
        </Async>
      </Card>

      {service === "" ? (
        <Card title="Failure simulation" right="Changes real service behaviour; alerts come from Prometheus rules (about a minute)">
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map(([key, text]) => <Button key={key} disabled={busy} onClick={() => run(`/simulations/${key}`, `${text} triggered. Watch Prometheus, Alertmanager, then Incidents.`)}>{text}</Button>)}
            <Button tone="success" disabled={busy} onClick={() => run("/simulations/reset", "Service reset to normal behaviour", 180000)}>Reset to normal</Button>
          </div>
          {note && <div role="status" className={`mt-3 ${note.ok ? "text-emerald-700" : "text-red-700"}`}>{note.text}</div>}
        </Card>
      ) : (
        <div className="text-xs text-slate-500">Failures for this site are triggered from <Link className="font-medium text-indigo-600" to={`/websites/${service}`}>its Demo Websites page</Link>, which also shows the incident they cause.</div>
      )}

      <Card title="Kubernetes pods" flush>
        <Async state={pods} empty={(d) => d.pods.length === 0}>
          {(d) => <div className="overflow-x-auto"><table className="table-flush"><thead><tr><th>Pod</th><th>Phase</th><th>Ready</th><th>Restarts</th><th>Version</th></tr></thead>
            <tbody>{d.pods.map((p) => <tr key={p.name}><td className="mono">{p.name}</td><td>{p.phase}</td><td><Badge text={p.ready ? "ready" : p.waiting_reason ?? "not ready"} tone={p.ready ? "green" : "red"} /></td><td>{p.restarts}</td><td>{p.version}</td></tr>)}</tbody></table></div>}
        </Async>
      </Card>

      <Card title="Recent logs" right="Loki, last 10 minutes">
        {logs.error && !logs.data ? <ErrorState message={logs.error} onRetry={logs.reload} /> : (
          <Async state={logs}>
            {(d) => (
              <>
                <div className="mb-2 text-xs text-slate-500">{Object.entries(d.level_counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}</div>
                <LogBox lines={d.entries.map((e) => ({ key: e.ts_ns, level: e.level, text: e.message ?? e.raw }))} />
              </>
            )}
          </Async>
        )}
      </Card>
    </div>
  );
}
