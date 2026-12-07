import { useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage, post } from "../api/client";
import type { Incident, Proposal, RecoveryAction } from "../api/types";
import { ServiceTag } from "./domain";
import { Badge, Button, IncidentLink, RISK_TONE, SeverityBadge, fmtTime, label } from "./ui";

const visible = (p: Proposal) => Object.fromEntries(Object.entries(p.parameters).filter(([k]) => !k.startsWith("_")));

/** One recovery proposal: what will run, why, how risky it is, the safety checks, and the decision controls. */
export default function ProposalCard({ p, onDecided, incident, action }: { p: Proposal; onDecided: () => void; incident?: Pick<Incident, "title" | "service" | "severity">; action?: RecoveryAction }) {
  const [who, setWho] = useState(() => localStorage.getItem("agentops.user") ?? "operator");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pending = p.status === "pending_approval";
  const field = "rounded border border-slate-300 bg-white px-2 py-1.5 text-xs placeholder:text-slate-400";

  async function decide(kind: "approve" | "reject") {
    setBusy(true);
    setErr(null);
    try {
      localStorage.setItem("agentops.user", who);
      await post(`/recovery/proposals/${p.id}/${kind}`, { decided_by: who, reason: reason || null });
      onDecided();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`rounded-md border bg-white ${pending ? "border-amber-300" : "border-slate-200"}`} data-testid="proposal-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2.5">
        <span className="mono text-[13px] font-semibold text-slate-900">{p.action_type}</span>
        <Badge text={`risk ${p.risk}`} tone={RISK_TONE[p.risk]} />
        <Badge text={p.status} tone={pending ? "amber" : p.status === "rejected" || p.status === "blocked" ? "red" : "green"} />
        {action && <Badge text={`execution ${action.status}`} tone={action.status === "succeeded" ? "green" : action.status === "failed" ? "red" : "indigo"} />}
        <span className="ml-auto text-2xs text-slate-500">{fmtTime(p.created_at)}</span>
      </div>
      <div className="grid gap-4 p-4 md:grid-cols-[1fr_auto]">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            {incident ? <><ServiceTag service={incident.service} /><span className="text-slate-300">/</span><IncidentLink id={p.incident_id}>{incident.title}</IncidentLink><SeverityBadge severity={incident.severity} /></>
              : <>Incident <IncidentLink id={p.incident_id} /></>}
          </div>
          <p className="text-slate-800"><span className="text-slate-500">Reason: </span>{p.rationale}</p>
          {p.parameters._current && (
            <p className="text-xs text-slate-600">Currently revision {p.parameters._current.revision} ({p.parameters._current.version}){p.parameters.target_version ? ` → target revision ${p.parameters.target_revision} (${p.parameters.target_version})` : ""}</p>
          )}
          <Link className="text-xs font-medium text-indigo-600 hover:underline" to={`/incidents/${p.incident_id}`}>Review evidence and diagnosis</Link>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer text-slate-500 hover:text-slate-700">Parameters{p.validation ? ` · safety validation ${p.validation.ok ? "passed" : "FAILED"} (${p.validation.checks.length} checks)` : ""}</summary>
            <pre className="mt-1 overflow-x-auto rounded border border-slate-200 bg-slate-50 p-2 text-[11px]">{JSON.stringify(visible(p), null, 2)}</pre>
            {p.validation && <ul className="mt-1 space-y-0.5">{p.validation.checks.map((c) => <li key={c.name}>{c.ok ? "✓" : "✗"} {label(c.name)}: {c.detail}</li>)}</ul>}
          </details>
          {p.approvals && p.approvals.length > 0 && (
            <ul className="text-xs text-slate-600">{p.approvals.map((a) => <li key={a.id}>{a.decision} by <b className="font-medium">{a.decided_by}</b> at {fmtTime(a.created_at)}{a.reason ? ` - "${a.reason}"` : ""}</li>)}</ul>
          )}
        </div>
        {pending && (
          <div className="w-full space-y-2 md:w-64">
            <input aria-label="Your name" value={who} onChange={(e) => setWho(e.target.value)} className={`${field} w-full`} />
            <input aria-label="Reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} className={`${field} w-full`} />
            <div className="flex gap-2">
              <Button tone="success" disabled={busy || !who.trim()} onClick={() => decide("approve")}>Approve & execute</Button>
              <Button tone="danger" disabled={busy || !who.trim()} onClick={() => decide("reject")}>Reject</Button>
            </div>
            {err && <div role="alert" className="text-xs text-red-700">{err}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
