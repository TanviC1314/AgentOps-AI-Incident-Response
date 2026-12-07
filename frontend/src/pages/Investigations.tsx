import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { get } from "../api/client";
import type { AgentExecution, AgentExecutionDetail, Incident, Page } from "../api/types";
import { useAsync } from "../api/useAsync";
import { DiagnosisView, ServiceTag, ToolCalls } from "../components/domain";
import { Icon } from "../components/icons";
import { Async, Badge, Card, IncidentLink, KeyValue, PageHeader, Pagination, StatusBadge, ago, fmtSeconds, fmtTime, label } from "../components/ui";

const duration = (e: { started_at: string; finished_at: string | null }) => (e.finished_at ? fmtSeconds((Date.parse(e.finished_at) - Date.parse(e.started_at)) / 1000) : "running");
const runTone = (s: string) => (s === "completed" || s === "succeeded" ? "green" : s === "failed" ? "red" : "violet");

export function Investigations() {
  const [page, setPage] = useState(1);
  const state = useAsync(() => get<Page<AgentExecution>>("/agent/executions", { page, page_size: 15 }), [page], 5000);
  const incidents = useAsync(() => get<Page<Incident>>("/incidents", { page_size: 100 }), [], 10000);
  const byId = new Map((incidents.data?.items ?? []).map((i) => [i.id, i]));
  return (
    <div className="space-y-4">
      <PageHeader title="Agent investigations" subtitle="Each run collects evidence with read-only tools, then proposes one recovery action. It never changes anything itself." />
      <Card flush>
        <Async state={state} empty={(d) => d.items.length === 0}>
          {(d) => (
            <>
              <div className="overflow-x-auto"><table className="table-flush">
                <thead><tr><th>Incident</th><th>Service</th><th>Mode</th><th>Status</th><th>Step</th><th>Duration</th><th>Started</th><th /></tr></thead>
                <tbody>{d.items.map((e) => {
                  const i = byId.get(e.incident_id);
                  return (
                    <tr key={e.id}>
                      <td className="max-w-[22rem]">{i ? <IncidentLink id={e.incident_id}>{i.title}</IncidentLink> : <IncidentLink id={e.incident_id} />}</td>
                      <td>{i ? <ServiceTag service={i.service} /> : "-"}</td>
                      <td><Badge text={e.mode} dot={false} /></td><td><Badge text={e.status} tone={runTone(e.status)} /></td>
                      <td className="text-xs text-slate-500">{e.current_node ? label(e.current_node) : "-"}</td>
                      <td className="tabular-nums">{duration(e)}</td>
                      <td className="whitespace-nowrap text-xs text-slate-500" title={fmtTime(e.started_at)}>{ago(e.started_at)}</td>
                      <td><Link className="font-medium text-indigo-600" to={`/investigations/${e.id}`}>Open</Link></td>
                    </tr>);
                })}</tbody></table></div>
              <Pagination page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Async>
      </Card>
    </div>
  );
}

export default function InvestigationDetail() {
  const { id = "" } = useParams();
  const state = useAsync(() => get<AgentExecutionDetail>(`/agent/executions/${id}`), [id], 4000);
  const incident = useAsync(async () => (state.data ? get<Incident>(`/incidents/${state.data.incident_id}`) : null), [state.data?.incident_id], 0);
  return (
    <div className="space-y-4">
      <Link to="/investigations" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600"><Icon name="back" size={12} />Investigations</Link>
      <Async state={state}>
        {(e) => (
          <>
            <PageHeader
              title={incident.data?.title ?? <>Investigation <span className="mono text-slate-400">{e.id.slice(0, 8)}</span></>}
              subtitle={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">{incident.data && <ServiceTag service={incident.data.service} />}<span>Incident <IncidentLink id={e.incident_id} /></span><span>Started {fmtTime(e.started_at)}</span><span>Finished {fmtTime(e.finished_at)}</span></span>}
              actions={<><Badge text={e.mode} dot={false} /><Badge text={e.status} tone={runTone(e.status)} />{incident.data && <StatusBadge status={incident.data.status} />}</>} />
            {e.error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">Error: {e.error}</div>}
            <div className="grid gap-4 xl:grid-cols-5">
              <Card title={`Steps (${e.tool_executions.length} tool calls)`} className="xl:col-span-2" right="Read-only tools">
                {e.tool_executions.length ? <ToolCalls calls={e.tool_executions} /> : <div className="text-slate-500">No tool calls recorded.</div>}
              </Card>
              <Card title="Findings and proposed action" className="xl:col-span-3">
                {e.diagnosis ? <DiagnosisView d={e.diagnosis} /> : <div className="text-slate-500">No diagnosis yet (current step: {e.current_node ? label(e.current_node) : "starting"}).</div>}
              </Card>
            </div>
            <Card title="Run details">
              <KeyValue rows={[["Execution", <span className="mono">{e.id}</span>], ["Mode", e.mode], ["Current step", e.current_node ? label(e.current_node) : "-"], ["Duration", duration(e)], ["Fallback", e.fallback_reason ?? "none"]]} />
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}
