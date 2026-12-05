import { NavLink, Outlet } from "react-router-dom";
import { IS_DEMO } from "../api/client";

const NAV = [
  ["/", "Overview"], ["/incidents", "Incidents"], ["/investigations", "Agent Investigations"], ["/approvals", "Recovery Approvals"],
  ["/service-health", "Service Health"], ["/deployments", "Deployment History"], ["/audit", "Audit Logs"],
] as const;

export default function Layout() {
  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-ink-600 bg-ink-800 md:min-h-screen md:w-60 md:border-b-0 md:border-r">
        <div className="px-4 py-4">
          <div className="text-lg font-semibold text-white">AgentOps</div>
          <div className="text-xs text-slate-400">AI incident response</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible" aria-label="Main">
          {NAV.map(([to, text]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `whitespace-nowrap rounded px-3 py-2 text-sm ${isActive ? "bg-ink-600 text-white" : "text-slate-300 hover:bg-ink-700"}`}>{text}</NavLink>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-4 md:p-6"><div className="mx-auto max-w-6xl">
          {IS_DEMO && (
            <div role="note" className="mb-4 rounded border border-amber-700 bg-amber-950 px-3 py-2 text-sm text-amber-200">
              Read-only demo: data recorded from a real run on a local Docker + kind stack. Buttons that change things are disabled here.{" "}
              <a className="underline" href="https://github.com/TanviC1314/AgentOps-AI-Incident-Response">Source and run instructions</a>
            </div>
          )}
          <Outlet />
        </div></main>
    </div>
  );
}
