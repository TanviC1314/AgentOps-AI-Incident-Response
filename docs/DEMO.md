# Running AgentOps

## Option 1: hosted demo (no setup)

Open https://tanvic1314.github.io/AgentOps-AI-Incident-Response/. It replays a recorded run, so actions are disabled.
The *Public Incidents* page loads live data from vendors' status pages.

## Option 2: run it live

Needs Docker Desktop (running), Node 20+, `kubectl` and [`kind`](https://kind.sigs.k8s.io/) on your `PATH`.
Commands are PowerShell, run from the repository root.

```powershell
./scripts/kind-setup.ps1
```

```powershell
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --build
```

Dashboard: http://localhost:3000 · API docs: http://localhost:8000/docs · Prometheus: http://localhost:9090/alerts ·
Grafana: http://localhost:3001

If a port is taken, set it in a `.env` file (for example `FRONTEND_PORT=3002`, `POSTGRES_PORT=5433`).
If PowerShell blocks the script, run `powershell -ExecutionPolicy Bypass -File scripts/kind-setup.ps1`.

### Fill it with data

```powershell
node scripts/run-scenarios.mjs
```

Injects failures into the three websites, approves each proposed recovery and waits for the verdict. Takes about 30 to
40 minutes and leaves one ShopFlow incident (*checkout unavailable*) awaiting approval. `node scripts/run-scenarios.mjs
all` instead runs every scenario each site offers.

## Break a website

1. *Demo Websites* → **ShopFlow** → **Open website**. Add something to the cart and check out: it works.
2. Back in AgentOps, under **Failure simulator**, press **Trigger** on *Checkout service unavailable*.
3. Place the order again: checkout now shows "Checkout is temporarily unavailable" with a reference id, and the cart is kept.
4. Within a minute or two Prometheus alerts and a ShopFlow incident appears with metrics, logs, diagnosis and evidence.
5. **Approve & execute**. The page shows recovery and then the verification checks.
6. Retry checkout on the site: the order goes through. PayFlow (http://localhost:8012) and BookEase
   (http://localhost:8013) are unaffected and work the same way (*payment returns 500*, *reservation unavailable*, ...).

Each site's simulator lists its own scenarios; the sites also share *database timeout*, *unhealthy instance* and
*failed deployment*.

If an older `agentops` cluster exists, delete it first (`kind delete cluster --name agentops`); it lacks the website ports.

## Try the live workflow

There is one active incident per service, so later alerts attach to a waiting one. Approve it on *Recovery Approvals*,
wait until it is resolved, press *Reset to normal* on the site's *Demo Websites* page and wait a minute. Then:

1. *Demo Websites* → a site → **Failed deployment** rolls a broken release to Kubernetes.
2. In about a minute Prometheus alerts and an incident appears.
3. Open it, read the diagnosis and evidence, then **Approve & execute**.
4. Watch verification on the incident page. *Audit Logs* records every step.

## Shut down

```powershell
docker compose -f docker-compose.yml -f docker-compose.k8s.yml down
```

```powershell
kind delete cluster --name agentops
```
