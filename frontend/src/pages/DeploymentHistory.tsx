import { useState } from "react";
import { get } from "../api/client";
import type { Revision, Snapshot } from "../api/types";
import { useAsync } from "../api/useAsync";
import { Async, Badge, Card, IncidentLink, PageHeader, fmtTime, label } from "../components/ui";

const SERVICES = [["", "Default API service"], ["shopflow", "ShopFlow"], ["payflow", "PayFlow"], ["bookease", "BookEase"]];

export default function DeploymentHistory() {
  const [service, setService] = useState("");
  const rev = useAsync(() => get<{ namespace: string; revisions: Revision[] }>("/deployments/history", service ? { service } : undefined), [service], 8000);
  const snaps = useAsync(() => get<Snapshot[]>("/deployments/snapshots", { limit: 30 }), [], 8000);
  return (
    <div className="space-y-4">
      <PageHeader title="Deployments" subtitle="Kubernetes rollout history and the state captured around each recovery."
        actions={<label className="flex items-center gap-2 text-xs text-slate-500">Service
          <select aria-label="Service" className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800" value={service} onChange={(e) => setService(e.target.value)}>
            {SERVICES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></label>} />
      <Card title="Rollout history (Kubernetes ReplicaSets)" flush right={rev.data && `namespace ${rev.data.namespace}`}>
        <Async state={rev} empty={(d) => d.revisions.length === 0}>
          {(d) => (
            <div className="overflow-x-auto"><table className="table-flush">
              <thead><tr><th>Revision</th><th>Version</th><th>Image</th><th>Created</th><th>Change cause</th><th /></tr></thead>
              <tbody>{d.revisions.map((r) => (
                <tr key={r.revision}><td className="tabular-nums">#{r.revision}</td><td>{r.version}</td><td className="mono">{r.image}</td><td className="whitespace-nowrap text-xs">{fmtTime(r.created_at)}</td>
                  <td className="text-xs text-slate-500">{r.change_cause ?? "-"}</td><td>{r.is_current && <Badge text="current" tone="green" />}</td></tr>))}</tbody></table></div>
          )}
        </Async>
      </Card>
      <Card title="Snapshots recorded around recoveries (PostgreSQL)" flush>
        <Async state={snaps} empty={(d) => d.length === 0}>
          {(d) => (
            <div className="overflow-x-auto"><table className="table-flush"><thead><tr><th>When</th><th>Reason</th><th>Version</th><th>Revision</th><th>Ready</th><th>Incident</th></tr></thead>
              <tbody>{d.map((s) => <tr key={s.id}><td className="whitespace-nowrap text-xs">{fmtTime(s.captured_at)}</td><td className="capitalize">{label(s.reason)}</td><td>{s.version}</td><td>{s.revision}</td><td className="tabular-nums">{s.ready_replicas}/{s.desired_replicas}</td><td>{s.incident_id && <IncidentLink id={s.incident_id} />}</td></tr>)}</tbody></table></div>
          )}
        </Async>
      </Card>
    </div>
  );
}
