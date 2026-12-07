import { get } from "../api/client";
import type { Incident, Page, Proposal, RecoveryAction } from "../api/types";
import { useAsync } from "../api/useAsync";
import { ServiceTag } from "../components/domain";
import ProposalCard from "../components/ProposalCard";
import { Async, Badge, Card, EmptyState, IncidentLink, PageHeader, RISK_TONE, ago, fmtTime, label } from "../components/ui";

const decisionTone = (s: string) => (s === "rejected" || s === "blocked" ? "red" : s === "pending_approval" ? "amber" : "green");

export default function Approvals() {
  const pending = useAsync(() => get<Page<Proposal>>("/recovery/proposals", { status: "pending_approval", page_size: 50 }), [], 4000);
  const history = useAsync(() => get<Page<Proposal>>("/recovery/proposals", { page_size: 25 }), [], 8000);
  const incidents = useAsync(() => get<Page<Incident>>("/incidents", { page_size: 100 }), [], 8000);
  const actions = useAsync(() => get<Page<RecoveryAction>>("/recovery/actions", { page_size: 100 }), [], 8000);
  const incidentOf = new Map((incidents.data?.items ?? []).map((i) => [i.id, i]));
  const actionOf = new Map((actions.data?.items ?? []).map((a) => [a.proposal_id, a]));
  const reload = () => { pending.reload(); history.reload(); actions.reload(); };

  return (
    <div className="space-y-4">
      <PageHeader title="Recovery approvals" subtitle="Medium and high-risk actions never run without a human decision. Approving queues execution, followed by automatic verification." />
      <section aria-label="Awaiting approval" className="space-y-3">
        <h2 className="text-[13px] font-semibold text-slate-800">Awaiting your decision {pending.data && <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-2xs text-amber-800">{pending.data.total}</span>}</h2>
        <Async state={pending} empty={(d) => d.items.length === 0}>
          {(d) => <div className="space-y-3">{d.items.map((p) => <ProposalCard key={p.id} p={p} incident={incidentOf.get(p.incident_id)} action={actionOf.get(p.id)} onDecided={reload} />)}</div>}
        </Async>
        {pending.data && pending.data.items.length === 0 && <EmptyState title="No proposals awaiting approval" hint="When the agent proposes a recovery action it appears here." />}
      </section>

      <Card title="Decision history" flush>
        <Async state={history} empty={(d) => d.items.filter((p) => p.status !== "pending_approval").length === 0}>
          {(d) => (
            <div className="overflow-x-auto"><table className="table-flush">
              <thead><tr><th>Proposed</th><th>Incident</th><th>Action</th><th>Risk</th><th>Decision</th><th>Decided by</th><th>Execution</th></tr></thead>
              <tbody>{d.items.filter((p) => p.status !== "pending_approval").map((p) => {
                const i = incidentOf.get(p.incident_id), a = actionOf.get(p.id), approval = p.approvals?.[0];
                return (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap text-xs text-slate-500" title={fmtTime(p.created_at)}>{ago(p.created_at)}</td>
                    <td className="max-w-[20rem]">{i ? <><IncidentLink id={p.incident_id}>{i.title}</IncidentLink><div><ServiceTag service={i.service} /></div></> : <IncidentLink id={p.incident_id} />}</td>
                    <td className="mono">{p.action_type}</td>
                    <td><Badge text={p.risk} tone={RISK_TONE[p.risk]} /></td>
                    <td><Badge text={p.status} tone={decisionTone(p.status)} /></td>
                    <td>{approval ? <>{approval.decided_by}<div className="text-2xs text-slate-500">{approval.reason ?? ""}</div></> : <span className="text-slate-400">{p.requires_approval ? "-" : "auto"}</span>}</td>
                    <td>{a ? <Badge text={a.verification ? `${label(a.status)}, ${a.verification.passed ? "verified" : "not verified"}` : a.status} tone={a.status === "succeeded" && a.verification?.passed ? "green" : a.status === "failed" || a.verification?.passed === false ? "red" : "indigo"} /> : <span className="text-slate-400">not run</span>}</td>
                  </tr>);
              })}</tbody></table></div>
          )}
        </Async>
      </Card>
    </div>
  );
}
