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

Injects each of the four failures for real, approves the proposed recovery and waits for the verdict. Takes about
10 to 15 minutes and leaves one incident awaiting approval.

## Try the live workflow

There is one active incident per service, so later alerts attach to a waiting one. Approve it on *Recovery Approvals*,
wait until it is resolved, press *Reset to normal* on *Service Health* and wait a minute. Then:

1. *Service Health* → **Failed deployment** rolls a broken release to Kubernetes.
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
