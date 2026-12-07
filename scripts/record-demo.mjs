// Records real API responses from a running AgentOps stack for the read-only public demo.
//   node scripts/record-demo.mjs [http://localhost:8000/api/v1]
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://localhost:8000/api/v1";
const responses = {};

// The key is what the dashboard requests; `query` holds parameters it passes separately.
async function record(key, query = "") {
  const res = await fetch(base + key + query);
  if (!res.ok) throw new Error(`${key}${query} -> HTTP ${res.status}`);
  return (responses[key] = await res.json());
}

await record("/stats/overview");
const incidents = await record("/incidents", "?page_size=100");
const executions = await record("/agent/executions", "?page_size=100");
await record("/recovery/proposals", "?page_size=100");
await record("/recovery/actions", "?page_size=100");
await record("/audit-logs", "?page_size=100");
for (const i of incidents.items) await record(`/incidents/${i.id}`);
for (const e of executions.items) await record(`/agent/executions/${e.id}`);
await record("/deployments/history");
await record("/deployments/snapshots", "?limit=30");
await record("/system/settings");
await record("/service/health");
await record("/service/metrics", "?window=1m");
await record("/kubernetes/pods");
await record("/logs", "?minutes=10&limit=40");
await record("/recovery/proposals", "?status=pending_approval&page_size=1");
const { websites } = await record("/websites");
// The System Health and Deployments pages can look at any website, so each one is recorded under `<path>?service=<name>`.
async function recordFor(path, name, query = "") {
  const res = await fetch(`${base}${path}?service=${name}${query}`);
  if (res.ok) responses[`${path}?service=${name}`] = await res.json();
}
for (const { name } of websites) {
  await recordFor("/service/health", name);
  await recordFor("/service/metrics", name, "&window=1m");
  await recordFor("/kubernetes/pods", name);
  await recordFor("/logs", name, "&minutes=10&limit=40");
  await recordFor("/deployments/history", name);
}
for (const { name } of websites) {
  const site = await record(`/websites/${name}`);
  if (site.pending_proposal_id) await record(`/recovery/proposals/${site.pending_proposal_id}`);
  await record(`/logs?service=${name}&level=ERROR&level=WARNING`, "&minutes=10&limit=30");
}

const out = new URL("../frontend/src/demo/data.json", import.meta.url);
mkdirSync(new URL(".", out), { recursive: true });
writeFileSync(out, JSON.stringify({ recorded_at: new Date().toISOString(), responses }, null, 1));
console.log(`recorded ${Object.keys(responses).length} responses, ${incidents.items.length} incidents`);
