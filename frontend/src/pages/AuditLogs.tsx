import { useState } from "react";
import { get } from "../api/client";
import type { AuditLog, Page } from "../api/types";
import { useAsync } from "../api/useAsync";
import { Async, Card, IncidentLink, PageHeader, Pagination, fmtTime } from "../components/ui";

export default function AuditLogs() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const state = useAsync(() => get<Page<AuditLog>>("/audit-logs", { page, page_size: 25, action: action || undefined }), [page, action], 6000);
  return (
    <div className="space-y-4">
      <PageHeader title="Audit logs" subtitle="Every decision, execution and simulation is recorded with who did it and why." />
      <Card flush>
        <div className="border-b border-slate-100 px-4 py-2.5">
          <input aria-label="Filter by action" placeholder="Filter by exact action, e.g. recovery.approved" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}
            className="w-full max-w-sm rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs placeholder:text-slate-400" />
        </div>
        <Async state={state} empty={(d) => d.items.length === 0}>
          {(d) => (
            <>
              <div className="overflow-x-auto"><table className="table-flush"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Incident</th><th>Details</th></tr></thead>
                <tbody>{d.items.map((a) => (
                  <tr key={a.id}><td className="whitespace-nowrap text-xs text-slate-500">{fmtTime(a.created_at)}</td><td>{a.actor}</td><td className="mono">{a.action}</td>
                    <td>{a.incident_id && <IncidentLink id={a.incident_id} />}</td><td className="mono max-w-md truncate text-slate-500">{a.details ? JSON.stringify(a.details) : ""}</td></tr>))}</tbody></table></div>
              <Pagination page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Async>
      </Card>
    </div>
  );
}
