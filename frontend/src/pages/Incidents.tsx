import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { get } from "../api/client";
import type { Incident, Page } from "../api/types";
import { useAsync } from "../api/useAsync";
import { INCIDENT_HEAD, IncidentRow } from "../components/domain";
import { Async, Card, PageHeader, Pagination } from "../components/ui";

const STATUSES = ["open", "investigating", "awaiting_approval", "recovering", "resolved", "failed"];
const SEVERITIES = ["critical", "high", "medium", "low"];
const SERVICES = ["shopflow", "payflow", "bookease", "demo-service"];
const PAGE_SIZE = 15;
const select = "rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800";

export default function Incidents() {
  const [params, setParams] = useSearchParams();
  const service = params.get("service") ?? "";
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [page, setPage] = useState(1);
  const state = useAsync(
    () => get<Page<Incident>>("/incidents", { status: status || undefined, severity: severity || undefined, service: service || undefined, page, page_size: PAGE_SIZE }),
    [status, severity, service, page], 5000,
  );
  const filtered = !!(status || severity || service);
  return (
    <div className="space-y-4">
      <PageHeader title="Incidents" subtitle="Everything Prometheus has alerted on, and what happened next." />
      <Card flush>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2.5">
          <label className="flex items-center gap-2 text-xs text-slate-500">Service
            <select aria-label="Service filter" className={select} value={service} onChange={(e) => { setParams(e.target.value ? { service: e.target.value } : {}); setPage(1); }}>
              <option value="">All</option>{SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-500">Status
            <select aria-label="Status filter" className={select} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-500">Severity
            <select aria-label="Severity filter" className={select} value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(1); }}>
              <option value="">All</option>{SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          {filtered && <button className="text-xs font-medium text-indigo-600" onClick={() => { setStatus(""); setSeverity(""); setParams({}); setPage(1); }}>Clear filters</button>}
        </div>
        <Async state={state} empty={(d) => d.items.length === 0}>
          {(d) => (
            <>
              <div className="overflow-x-auto"><table className="table-flush"><thead>{INCIDENT_HEAD}</thead>
                <tbody>{d.items.map((i) => <IncidentRow key={i.id} i={i} />)}</tbody></table></div>
              <Pagination page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Async>
      </Card>
    </div>
  );
}
