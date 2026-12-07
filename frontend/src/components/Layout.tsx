import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { get } from "../api/client";
import type { Page, Proposal } from "../api/types";
import { useAsync } from "../api/useAsync";
import { Icon, type IconName } from "./icons";

type Item = { to: string; text: string; icon: IconName; badge?: boolean };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Monitor", items: [
    { to: "/", text: "Overview", icon: "overview" },
    { to: "/websites", text: "Demo Websites", icon: "globe" },
    { to: "/incidents", text: "Incidents", icon: "incident" },
  ] },
  { title: "Respond", items: [
    { to: "/investigations", text: "Agent Investigations", icon: "search" },
    { to: "/approvals", text: "Recovery Approvals", icon: "shield", badge: true },
    { to: "/deployments", text: "Deployments", icon: "deploy" },
  ] },
  { title: "Govern", items: [
    { to: "/audit", text: "Audit Logs", icon: "list" },
    { to: "/system-health", text: "System Health", icon: "pulse" },
    { to: "/settings", text: "Settings", icon: "settings" },
  ] },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-500 text-white"><Icon name="bolt" size={16} /></span>
      <div className="leading-tight"><div className="text-[14px] font-semibold text-white">AgentOps</div><div className="text-2xs text-slate-400">Incident response</div></div>
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  // Real count of proposals waiting on a person, so the badge never overstates.
  const pending = useAsync(() => get<Page<Proposal>>("/recovery/proposals", { status: "pending_approval", page_size: 1 }), [], 5000);
  const waiting = pending.data?.total ?? 0;

  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4" aria-label="Main">
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="mb-1 px-2 text-2xs font-semibold uppercase tracking-wider text-slate-500">{g.title}</div>
          {g.items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.to === "/"}
              className={({ isActive }) => `group flex items-center gap-2.5 rounded px-2 py-1.5 text-[13px] ${isActive ? "bg-navy-700 font-medium text-white" : "text-slate-300 hover:bg-navy-800 hover:text-white"}`}>
              <Icon name={it.icon} size={16} className="opacity-80" />
              <span className="flex-1">{it.text}</span>
              {it.badge && waiting > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-2xs font-semibold text-amber-950" aria-label={`${waiting} awaiting approval`}>{waiting}</span>}
            </NavLink>
          ))}
        </div>
      ))}
      <div className="mt-auto border-t border-navy-700 pt-3">
        <NavLink to="/public-incidents" className={({ isActive }) => `flex items-center gap-2.5 rounded px-2 py-1.5 text-xs ${isActive ? "bg-navy-700 text-white" : "text-slate-400 hover:bg-navy-800 hover:text-white"}`}>
          <Icon name="public" size={14} />Public status incidents
        </NavLink>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-navy-900 lg:flex">
        <div className="border-b border-navy-700 px-4 py-4"><Brand /></div>
        {nav}
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between bg-navy-900 px-4 py-3 lg:hidden">
        <Brand />
        <button aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-1.5 text-slate-200 hover:bg-navy-800"><Icon name={open ? "close" : "menu"} size={20} /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-20 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/50" />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-navy-900 pt-14 shadow-xl" onClick={(e) => e.stopPropagation()}>{nav}</aside>
        </div>
      )}

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1280px] px-4 py-5 lg:px-8 lg:py-6"><Outlet /></div>
      </main>
    </div>
  );
}
