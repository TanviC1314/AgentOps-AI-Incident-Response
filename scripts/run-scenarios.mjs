// Fills a running Kubernetes-mode stack with real incidents: each failure is injected, detected by Prometheus,
// investigated, approved and verified. The last one is left awaiting approval so you can approve it live.
//   node scripts/run-scenarios.mjs
const API = process.env.AGENTOPS_URL ?? "http://localhost:8000/api/v1";
const PROM = process.env.PROMETHEUS_URL ?? "http://localhost:9090";
const SCENARIOS = ["failed_deployment", "high_error_rate", "high_latency", "unhealthy_instances"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(url, body, method = body ? "POST" : "GET") {
  const res = await fetch(url, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${url} -> HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

async function until(what, fn, seconds = 420) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(5000)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`timed out waiting for: ${what}`);
}

const incidents = async () => (await call(`${API}/incidents?page_size=100`)).items;
const quiet = () => until("alerts to clear", async () => (await call(`${PROM}/api/v1/alerts`)).data.alerts.length === 0);
// A failed recovery can escalate to a new proposal, which puts the incident back in awaiting_approval.
const settled = (id) => until("recovery to finish", async () => {
  const incident = await call(`${API}/incidents/${id}`);
  return ["resolved", "failed", "awaiting_approval"].includes(incident.status) && incident;
});

const pending = async () => (await call(`${API}/recovery/proposals?status=pending_approval`)).items;

async function approvePending() {
  for (let items = await pending(); items.length; items = await pending()) {
    const p = items[0];
    await call(`${API}/recovery/proposals/${p.id}/approve`, { decided_by: "demo-operator", reason: "demo run" });
    console.log(`  approved ${p.action_type} -> ${(await settled(p.incident_id)).status}`);
  }
}

async function trigger(scenario) {
  await quiet();
  const before = new Set((await incidents()).map((i) => i.id));
  console.log(`${scenario}: injecting`);
  await call(`${API}/simulations/${scenario}`, undefined, "POST");
  const incident = await until("a new incident with a proposal", async () =>
    (await incidents()).find((i) => !before.has(i.id) && ["awaiting_approval", "resolved", "failed"].includes(i.status)));
  console.log(`  ${incident.title} -> ${incident.status}`);
}

const reset = () => call(`${API}/simulations/reset`, undefined, "POST");

await reset();
await approvePending();
for (const scenario of SCENARIOS) {
  await trigger(scenario);
  await approvePending();
  await reset();
}
await trigger("high_latency");
console.log("done: one incident is awaiting approval (run `Reset to normal` in the dashboard when finished)");
