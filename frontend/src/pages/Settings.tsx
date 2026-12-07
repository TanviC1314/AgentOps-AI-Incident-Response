import type { ReactNode } from "react";
import { get } from "../api/client";
import type { SystemSettings } from "../api/types";
import { useAsync } from "../api/useAsync";
import { SiteLogo } from "../components/icons";
import { Async, Badge, Card, KeyValue, PageHeader, RISK_TONE } from "../components/ui";

const yes = (on: boolean) => <Badge text={on ? "enabled" : "disabled"} tone={on ? "green" : "slate"} />;

/** Read-only: what this AgentOps instance is allowed to do. Nothing here can be changed from the browser. */
export default function Settings() {
  const state = useAsync(() => get<SystemSettings>("/system/settings"), [], 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" subtitle="The safety policy and integrations this instance runs with. Values come from its configuration and are read-only here." />
      <Async state={state}>
        {(s) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Recovery safety">
              <KeyValue rows={[
                ["Allowed actions", <span className="flex flex-wrap gap-1">{s.safety.actions_allowed.map((a) => <span key={a} className="mono rounded bg-slate-100 px-1.5">{a}</span>)}</span>],
                ["Approval required", <span className="flex flex-wrap gap-1">{s.safety.approval_required_for_risk.map((r) => <Badge key={r} text={`${r} risk`} tone={RISK_TONE[r]} />)}</span>],
                ["Replica limits", `${s.safety.min_replicas} to ${s.safety.max_replicas}`],
                ["Namespace", <span className="mono">{s.safety.namespace}</span>],
                ["Kubernetes", yes(s.safety.kubernetes_enabled)],
                ["Failure simulation", yes(s.simulation_enabled)],
              ] as [string, ReactNode][]} />
              <p className="mt-3 text-xs text-slate-500">The agent can only run the actions listed above, only inside the namespace shown, and only after approval for the risk levels listed. It cannot run arbitrary commands.</p>
            </Card>
            <Card title="Recovery verification">
              <KeyValue rows={[
                ["Max error rate", `${(s.verification.max_error_rate * 100).toFixed(0)}%`],
                ["Max p95 latency", `${s.verification.max_p95_latency_seconds}s`],
                ["Consecutive passes", s.verification.required_consecutive_passes],
                ["Timeout", `${s.verification.timeout_seconds}s`],
              ] as [string, ReactNode][]} />
              <p className="mt-3 text-xs text-slate-500">An incident is only marked resolved after live metrics meet these thresholds, not when the action finishes.</p>
            </Card>
            <Card title="Agent">
              <KeyValue rows={[["Mode", <Badge text={s.agent.mode} dot={false} />], ["Provider", s.agent.provider ?? "none"], ["Model", s.agent.model ?? "none"], ["Environment", s.environment]] as [string, ReactNode][]} />
              <p className="mt-3 text-xs text-slate-500">{s.agent.mode === "llm" ? "The model writes the explanation; every state change is still made by deterministic code." : "Diagnosis uses the deterministic rule engine. No model is called."}</p>
            </Card>
            <Card title="Monitored services" flush>
              <ul className="divide-y divide-slate-100">
                {s.monitored_services.map((m) => (
                  <li key={m.name} className="flex items-center gap-3 px-4 py-2.5"><SiteLogo name={m.name} size={24} /><div className="flex-1"><div className="font-medium text-slate-800">{m.title ?? m.name}</div><div className="mono text-slate-500">{m.name}</div></div><Badge text={m.kind} dot={false} /></li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </Async>
    </div>
  );
}
