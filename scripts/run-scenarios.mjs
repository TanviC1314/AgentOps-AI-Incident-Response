// Fills a running Kubernetes-mode stack with real incidents: each failure is injected, detected by Prometheus,
// investigated, approved and verified. The last one is left awaiting approval so you can approve it live.
//   node scripts/run-scenarios.mjs                                  a representative run across every service
//   node scripts/run-scenarios.mjs all                              every scenario every website defines (long)
//   node scripts/run-scenarios.mjs shopflow:checkout_unavailable ... chosen ones only
const API = process.env.AGENTOPS_URL ?? "http://localhost:8000/api/v1";
const PROM = process.env.PROMETHEUS_URL ?? "http://localhost:9090";
const DEFAULT_PLAN = [
  "demo-service:failed_deployment", "demo-service:high_latency",
  "shopflow:failed_deployment", "payflow:failed_deployment", "bookease:failed_deployment",
  "shopflow:checkout_unavailable", "payflow:payment_500", "bookease:reservation_unavailable",
  "payflow:database_timeout", "shopflow:search_slow", "bookease:booking_unhealthy",
];
const args = process.argv.slice(2);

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

async function trigger(service, scenario) {
  await quiet();
  const before = new Set((await incidents()).map((i) => i.id));
  console.log(`${service} ${scenario}: injecting`);
  await call(`${API}/simulations/${scenario}?service=${service}`, undefined, "POST");
  const incident = await until("a new incident with a proposal", async () =>
    (await incidents()).find((i) => !before.has(i.id) && ["awaiting_approval", "resolved", "failed"].includes(i.status)));
  const strays = (await incidents()).filter((i) => !before.has(i.id) && i.service !== service);
  if (strays.length) throw new Error(`failure in ${service} also raised incidents for ${strays.map((i) => i.service)}`);
  console.log(`  ${incident.title} [${incident.service}] -> ${incident.status}`);
  return incident.id;
}

const reset = (service) => call(`${API}/simulations/reset?service=${service}`, undefined, "POST");

const everything = async () => (await call(`${API}/websites`)).websites.flatMap((w) => w.scenarios.map((s) => `${w.name}:${s.id}`));
const chosen = args[0] === "all" ? await everything() : args;

await approvePending();
const results = [];
for (const entry of chosen.length ? chosen : DEFAULT_PLAN) {
  const [service, scenario] = entry.split(":");
  await reset(service);
  const id = await trigger(service, scenario);
  await approvePending();
  const done = await call(`${API}/incidents/${id}`);
  const actions = (await call(`${API}/recovery/actions?incident_id=${id}`)).items;
  results.push(`${entry}: ${done.status} via ${actions.map((a) => `${a.action_type}(${a.verification?.passed ? "verified" : "not verified"})`).join(", ") || "no action"}`);
  console.log("  " + results.at(-1));
  await reset(service);
}
console.log(["", ...results].join(String.fromCharCode(10)));
if (!chosen.length) {
  await trigger("shopflow", "checkout_unavailable");
  console.log("done: one ShopFlow checkout incident is awaiting approval (use Reset to normal on its page when finished)");
}
