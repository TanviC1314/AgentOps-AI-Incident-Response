import { useAsync } from "../api/useAsync";
import { Async, Badge, Card, PageHeader, SeverityBadge, fmtSeconds, fmtTime } from "../components/ui";

// Free, keyless Statuspage APIs that allow browser requests. Fetched directly: this is reference data and never
// enters AgentOps' incident database.
export const SOURCES = [
  ["GitHub", "https://www.githubstatus.com"],
  ["npm", "https://status.npmjs.org"],
  ["Docker", "https://www.dockerstatus.com"],
] as const;

interface StatuspageIncident { id: string; name: string; status: string; impact?: string; created_at: string; resolved_at?: string | null; shortlink?: string }
export interface PublicIncident extends StatuspageIncident { source: string }

const SEVERITY: Record<string, string> = { critical: "critical", major: "high", minor: "medium", none: "low" };

export async function fetchPublicIncidents(): Promise<{ incidents: PublicIncident[]; unavailable: string[] }> {
  const results = await Promise.allSettled(SOURCES.map(async ([source, base]) => {
    const res = await fetch(`${base}/api/v2/incidents.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { incidents: StatuspageIncident[] };
    return body.incidents.slice(0, 10).map((i) => ({ ...i, source }));
  }));
  const incidents = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const unavailable = SOURCES.filter((_, i) => results[i].status === "rejected").map(([source]) => source);
  if (unavailable.length === SOURCES.length) throw new Error("No public status page could be reached");
  incidents.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { incidents, unavailable };
}

const duration = (i: PublicIncident) => (i.resolved_at ? fmtSeconds((Date.parse(i.resolved_at) - Date.parse(i.created_at)) / 1000) : "ongoing");

export default function PublicIncidents() {
  const state = useAsync(fetchPublicIncidents, []);
  return (
    <div className="space-y-4">
      <PageHeader title="Public status incidents" subtitle="Live from vendors' public status pages, for comparison. AgentOps did not detect or handle these." />
      <Card flush>
        <Async state={state} empty={(d) => d.incidents.length === 0}>
          {(d) => (
            <>
              {d.unavailable.length > 0 && <div className="border-b border-slate-100 px-4 py-2 text-xs text-amber-800">Unavailable right now: {d.unavailable.join(", ")}</div>}
              <div className="overflow-x-auto"><table className="table-flush"><thead><tr><th>Started</th><th>Source</th><th>Incident</th><th>Impact</th><th>Status</th><th>Duration</th></tr></thead>
                <tbody>{d.incidents.map((i) => (
                  <tr key={`${i.source}-${i.id}`}>
                    <td className="whitespace-nowrap text-xs text-slate-500">{fmtTime(i.created_at)}</td><td>{i.source}</td>
                    <td>{i.shortlink?.startsWith("https://") ? <a className="font-medium text-indigo-600 hover:underline" href={i.shortlink} target="_blank" rel="noreferrer">{i.name}</a> : i.name}</td>
                    <td><SeverityBadge severity={SEVERITY[i.impact ?? "none"] ?? "low"} /></td>
                    <td><Badge text={i.status} tone={i.status === "resolved" ? "green" : "amber"} /></td><td className="whitespace-nowrap">{duration(i)}</td>
                  </tr>))}</tbody></table></div>
            </>
          )}
        </Async>
      </Card>
    </div>
  );
}
