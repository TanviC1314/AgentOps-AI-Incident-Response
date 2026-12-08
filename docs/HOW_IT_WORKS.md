# AgentOps: instructions and how it works

AgentOps watches running services, investigates an outage with real metrics and logs, proposes a fix, waits for a person
to approve it, applies it, and only calls it resolved after live checks pass.

- **Part A** is the instruction manual: install, run, use, fix problems.
- **Part B** explains the architecture and how each piece works.

For the 10-minute talk track see [PRESENTATION.md](PRESENTATION.md).

---

# Part A: Instructions

## A1. What you need

Windows with PowerShell, **Docker Desktop**, `kubectl` and [`kind`](https://kind.sigs.k8s.io/) on your `PATH`.
Node 20+ and Python 3.11 are only needed to run the tests or republish the hosted page.

## A2. First-time setup

Start Docker Desktop, wait until it says it is running, then run these from the repository folder.

```powershell
./scripts/kind-setup.ps1
```

This creates the local Kubernetes cluster, builds and deploys the websites, and creates a restricted access key for
recovery actions. If PowerShell blocks it, use `powershell -ExecutionPolicy Bypass -File scripts/kind-setup.ps1`.

```powershell
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --build
```

## A3. Every time after that

Start Docker Desktop, then:

```powershell
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d
```

Give it a minute or two. It is ready when *Demo Websites* shows all three sites **Healthy**.

## A4. Addresses

| What | Address |
| --- | --- |
| AgentOps dashboard | http://localhost:3000 |
| ShopFlow (shop) | http://localhost:8011 |
| PayFlow (payments) | http://localhost:8012 |
| BookEase (bookings) | http://localhost:8013 |
| API documentation | http://localhost:8000/docs |
| Prometheus alerts | http://localhost:9090/alerts |
| Grafana | http://localhost:3001 |

If a port is already taken, set another in a `.env` file, for example `FRONTEND_PORT=3002` (the dashboard is then at
http://localhost:3002).

## A5. Break a website and recover it

1. Dashboard → **Demo Websites** → **ShopFlow** → **Open website**. Add something to the cart and check out: it works.
2. Back in the dashboard, under **Failure simulator**, press **Trigger** on *Checkout service unavailable*.
3. Try checkout again. It now fails with an error message and a reference number.
4. Wait 1 to 2 minutes. Under **Incidents** a new ShopFlow incident appears.
5. Open it and read the diagnosis, evidence and logs.
6. Press **Approve & execute**.
7. Wait for the status to go from *Recovering* to *Resolved* (up to about 3 minutes).
8. Try checkout again: it works.

PayFlow (*payment returns 500*) and BookEase (*reservation unavailable*) work the same way. **Reset to normal** on the
site's page removes an injected failure at any time. It does not close an incident that is already waiting: approve that
one so it can finish, otherwise new alerts for that site keep attaching to it.

## A6. Stop it

```powershell
docker compose -f docker-compose.yml -f docker-compose.k8s.yml down
```

Incident history is kept. To remove the cluster too: `kind delete cluster --name agentops`.

## A7. If something goes wrong

| Problem | Fix |
| --- | --- |
| Nothing opens on `localhost` | Docker Desktop is not running. Start it, then run the command in A3. |
| You see an old design | Press `Ctrl+F5`. Also check you opened your local address, not the hosted page. |
| Recovery fails or pods show *n/a* after a week or more | The recovery access key lasts **7 days**. Run `./scripts/kind-setup.ps1` again, then `docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --force-recreate backend`. |
| No incident appears after triggering | Wait 2 minutes and check http://localhost:9090/alerts. If an incident for that site is already open, the alert attached to it. |
| A site stays *Degraded* | Press **Reset to normal** on its page, then wait a minute for the metrics to clear. |
| Changed website code but nothing changed | Run `./scripts/kind-setup.ps1`, then `kubectl --context kind-agentops -n agentops-demo delete pod --all` (not `rollout restart`, which counts as a new deployment and can skew the next diagnosis). |
| `kind` is "not recognized" | Add the folder that holds `kind.exe` to your `PATH` for that terminal. |

## A8. The hosted page

https://tanvic1314.github.io/AgentOps-AI-Incident-Response/ shows the dashboard replaying a recorded run. It needs no
setup, but buttons that change things are disabled and the three websites do not run there.

---

# Part B: Architecture and how it works

## 1. The big picture

AgentOps has two halves.

- **The monitored workload:** three small websites (ShopFlow, PayFlow, BookEase) plus a generic `demo-service`, all running in
  a Kubernetes cluster (kind) in the namespace `agentops-demo`. They produce real metrics and logs.
- **AgentOps itself:** a FastAPI backend with a Redis-backed worker and PostgreSQL, a React dashboard, and the
  observability stack it reads from (Prometheus, Alertmanager, Loki, Promtail, Grafana).

```mermaid
flowchart LR
  subgraph K8s[Kubernetes: agentops-demo]
    S1[shopflow]:::site
    S2[payflow]:::site
    S3[bookease]:::site
    S0[demo-service]:::site
  end
  S1 & S2 & S3 & S0 -->|/metrics| PROM[Prometheus + alert rules]
  S1 & S2 & S3 & S0 -->|JSON logs| PT[Promtail] --> LOKI[Loki]
  PROM -->|firing| AM[Alertmanager]
  AM -->|POST /alerts/webhook| API
  subgraph AgentOps
    API[FastAPI API] --> PG[(PostgreSQL)]
    API -->|enqueue| REDIS[(Redis)]
    REDIS --> WORKER[Worker]
    WORKER --> AGENT[Investigation agent]
    AGENT -->|read-only tools| PROM
    AGENT -->|read-only tools| LOKI
    AGENT -->|read-only tools| K8S[Kubernetes API]
    AGENT --> VAL[Safety validation]
    VAL --> APPROVAL{Human approval}
    APPROVAL --> REC[Recovery engine]
    REC -->|restricted service account| K8S
    REC --> VER[Verification]
    VER --> PG
  end
  UI[React dashboard] --> API
  classDef site fill:#fff,stroke:#64748b
```

## 2. The life of one incident

This is what happened in the live demo when checkout was broken on ShopFlow.

| # | Step | Who does it | Where it is recorded |
| --- | --- | --- | --- |
| 1 | A failure is injected into one site (or a real fault occurs). Requests start returning 5xx. | the site | its `/metrics` and logs |
| 2 | Prometheus scrapes the metrics. A rule such as `HighErrorRate` (more than 20% 5xx for 30 seconds) turns **firing**. | Prometheus | Prometheus alerts |
| 3 | Alertmanager sends a webhook to `POST /alerts/webhook`. | Alertmanager | AgentOps `alerts` |
| 4 | The backend creates (or attaches to) an **incident** for that service, status `open`, and queues an investigation. | API | PostgreSQL, audit log |
| 5 | A worker picks the job. Status `investigating`. The agent gathers evidence with read-only tools. | worker + agent | agent run and tool calls |
| 6 | The agent produces a **diagnosis** with evidence and **one proposed action** with a risk level. | agent | proposal |
| 7 | Safety validation checks the proposal. If it passes, status `awaiting_approval`. | validation code | validation checks |
| 8 | A person reviews the evidence and clicks **Approve & execute** (or **Reject**). | human | audit log with their name |
| 9 | Status `recovering`. The recovery engine applies the action to Kubernetes. | recovery engine | recovery action |
| 10 | **Verification** re-reads live metrics until they are healthy twice in a row, or times out. | verification | verification checks |
| 11 | `resolved` if verification passed, `failed` if not. | state machine | incident and audit log |

### The state machine

```
open → investigating → awaiting_approval → recovering → resolved
            │                  │                 │
            │                  │                 └→ failed, or back to awaiting_approval
            │                  └→ open (rejected, to try again) or failed
            └→ failed, or back to open
failed → investigating   (a person can ask for a fresh investigation)
resolved                 (final)
```

The allowed transitions live in `backend/app/services/incidents.py`. Nothing outside that code changes an incident's
status, and in particular **the LLM never does**.

There is one active incident per service: if more alerts arrive for the same service they attach to the incident that is
already open, so one outage does not produce ten incidents.

## 3. The pieces in detail

### 3.1 Detection: Prometheus and Alertmanager

Rules live in `infra/prometheus/rules/`. The ones used here are `HighErrorRate`, `HighLatency`, `DatabaseTimeout`,
`ServiceUnavailable` and `UnhealthyInstances`. Every rule keeps the `service` label, so an alert for ShopFlow only ever
produces an incident for ShopFlow. The alerts are real: if Prometheus does not fire, there is no incident. The dashboard
never invents incidents.

### 3.2 The backend (modular monolith)

```
backend/app/
  api/          HTTP routers only (incidents, recovery, websites, simulations, system, stats, webhook ...)
  schemas/      Pydantic request and response models
  models/       SQLAlchemy models and enums
  repositories/ database access
  services/     incident lifecycle, alerts, audit, catalog of allowed services, simulation
  agent/        LangGraph workflow, tools, rule-based analysis, optional LLM
  recovery/     validation, proposals, executor, verification
  integrations/ Prometheus, Loki, Kubernetes and demo-service clients
  workers/      Redis-backed investigation worker
```

One process and one deployable keeps it simple. The worker is the same codebase running a different command, so it can
be scaled separately.

### 3.3 The investigation agent

The agent is a small LangGraph workflow. It can call these **read-only tools** (`agent/tools.py`):

| Tool | Reads |
| --- | --- |
| `get_service_health` | direct probe of `/health` and `/ready`, plus Prometheus `up` |
| `get_service_metrics` | 5xx ratio, p95 latency, request rate, database timeouts, unhealthy instances |
| `get_recent_logs` | recent log lines and level counts from Loki |
| `get_kubernetes_pods` | pod phase, readiness, restarts, version |
| `get_deployment_status`, `get_deployment_history` | current revision and rollout history |
| `get_previous_incidents` | similar earlier incidents |
| `propose_recovery_action` | the only tool that writes, and it only records a *proposal* |

Each call is stored with its inputs and outputs, so the incident page can show exactly what the agent looked at.

The tools take a `service` argument, so the same agent investigates ShopFlow, PayFlow or BookEase.

**Diagnosis has two modes** (shown on the *Settings* page):

- **Rules (default):** `agent/analysis.py` builds numbered evidence items (E1, E2, ...) from the alert, Prometheus, the
  probe, Loki and Kubernetes, then applies deterministic rules in this order:
  1. High errors or the service down, **and** a deployment changed shortly before, **and** a previous revision exists →
     *faulty release*, propose `rollback_deployment`. Confirmed (high confidence) only if the metrics, the logs tagged with
     the new version, and the timing all agree.
  2. Database timeouts reported by the app → propose `restart_pods` to rebuild connections.
  3. Instances failing health checks without a high error rate → propose `restart_pods` on the unhealthy pods.
  4. High latency, errors or downtime with no matching deployment → *cause not determined*, propose the least invasive
     action, `restart_pods`, and say so (this is the *Hypothesis* label you see in the demo).
  5. Nothing observable → propose no action and ask for manual review.

  Every claim cites evidence ids, and each diagnosis carries a confidence (high, medium or low). No API key is needed.
- **LLM (optional):** a model may write the explanation, but its output is parsed into a fixed structure and checked by the
  same validation. It cannot change state or execute anything.

### 3.4 Safety validation

Before a proposal reaches a human it passes `recovery/validation.py`:

1. **Action permitted:** only `restart_pods`, `rollback_deployment`, `scale_deployment` are allowed.
2. **Parameters valid:** they match the action's schema (for example replicas within the configured min and max).
3. **Scope restricted:** namespace and deployment are fixed in code for that service, not taken from the proposal.
4. **Cluster reachable:** the deployment's state was actually read from Kubernetes.
5. **Pods match scope:** there are pods to act on.

It also assigns a **risk level**: rollback is high, restart is medium, scaling up is low, scaling down is medium.
Medium and high never run without a human decision.

### 3.5 Approval

The dashboard shows each pending proposal with the incident, service, action, risk, reason, evidence link and the
validation checks. The approver types their name and optionally a reason, then approves or rejects. Both decisions are
written to the audit log. (There is no login in Phase 1: the name is self-declared, so run it on localhost only.)

### 3.6 Recovery

`recovery/executor.py` runs the approved action through `recovery/engine.py` using a Kubernetes **service account that
only has rights in `agentops-demo` and only on the named demo deployments** (`k8s/` RBAC uses `resourceNames`, no
ClusterRole, no wildcards, no access to secrets). If Kubernetes is not reachable, the system **fails closed**: nothing
runs and the incident says why.

- `restart_pods` deletes the pods so the deployment recreates them (this also clears any in-memory fault).
- `rollback_deployment` rolls back to the previous revision and waits for the rollout (up to 120 seconds).
- `scale_deployment` changes the replica count within the configured limits.

### 3.7 Verification

An action finishing is not success. `recovery/verification.py` re-queries Prometheus until the service is healthy:

- 5xx error ratio at or below **5%**,
- p95 latency at or below **0.5 s**,
- for **2 consecutive checks**, within **150 seconds**.

Pass → `resolved`. Timeout or failure → `failed`, with the checks shown on the incident. These thresholds are shown on
the *Settings* page and come from configuration.

### 3.8 Audit and observability

Every meaningful step (webhook received, status change, tool call, approval, execution, verification) is written to
`audit_logs` and shown on **Audit Logs**. AgentOps also exposes its own `/metrics` (investigation counts and durations,
tool failures, service error rate) and OpenTelemetry spans, and ships a Grafana dashboard.

### 3.9 Start-up safety

On start, interrupted work is reconciled: investigations that were running are re-queued, and recoveries that were
mid-execution are marked failed and **never re-run**, because repeating an action blindly could do harm.

## 4. The three demo websites

`demo-service/` is one FastAPI app and one Docker image. The environment variable `SERVICE_NAME` decides which site it
becomes (`shopflow`, `payflow`, `bookease` or the generic `demo-service`), and Kubernetes runs four deployments of it.

| | ShopFlow | PayFlow | BookEase |
| --- | --- | --- | --- |
| Looks like | online shop | business payments app | booking site |
| Pages | home, shop with filters, product, wishlist, cart, checkout, confirmation | overview, transactions, transaction detail, send payment | search, listing, venue and rooms, reserve, confirmation, bookings |
| Backend module | `app/sites/shopflow.py` | `app/sites/payflow.py` | `app/sites/bookease.py` |
| Frontend | `app/web/shopflow/` | `app/web/payflow/` | `app/web/bookease/` |

Each frontend is plain JavaScript with no build step, with a shared stylesheet and helpers in `app/web/shared/`.
User-entered text is rendered as text, never HTML.

### Faults are scoped, so failures look natural

A fault can apply to the whole service or only to one part. For example *Checkout service unavailable* returns 503 only
on the checkout call, so browsing still works while buying fails, just as a customer would experience a real partial
outage. Each site has its own list of scenarios (see the cheat sheet in [PRESENTATION.md](PRESENTATION.md)) plus the
shared ones: database timeout, unhealthy instance and failed deployment.

How a failure is triggered: the dashboard calls `POST /simulations/{scenario}?service=<site>`, the backend forwards it to
that site's own control endpoint, and the site changes its behaviour. *Reset to normal* calls
`POST /simulations/reset?service=<site>`. Only services listed in `services/catalog.py` can be targeted.

### What is real and what is sample data

- **Real:** requests, errors, latency, logs, metrics, Prometheus alerts, Kubernetes restarts and rollbacks.
- **Sample:** product, transaction and venue data (held in memory, reset on restart).
- **Injected:** the "database timeout" is raised inside the app, because the sites have no database.
- **Cart:** the server keeps carts in memory, so a pod restart clears them. The shop therefore keeps a copy in the
  browser and restores it, which is why a customer does not lose their basket when recovery restarts the pod.

Background traffic from a built-in load generator exercises the sites so that metrics stay populated. Those requests are
marked `synthetic-` and never change stored state.

## 5. The dashboard

React, TypeScript, Vite, Tailwind, Recharts and React Router. Light theme with a navy sidebar.

| Page | Purpose |
| --- | --- |
| Overview | incident counts, recovery success rate, average recovery time, 14-day chart, service health, recent activity |
| Demo Websites | each site's health, open it, view its incidents, and the failure simulator |
| Incidents | filterable list; detail page with lifecycle, diagnosis, evidence, proposals, recovery, logs, timeline |
| Agent Investigations | the agent's steps, tools called and findings for each run |
| Recovery Approvals | pending decisions plus the history of past ones |
| Deployments | revision history per service |
| Audit Logs | every recorded action |
| System Health | live probe, Prometheus, pods and Loki logs per service |
| Settings | read-only view of the safety policy and integrations |

The data on every page comes from the backend API; nothing is hard-coded in the UI.

### The hosted read-only portal

GitHub Pages cannot run a backend, so the hosted copy is the same dashboard with an adapter that replays
`frontend/src/demo/data.json`, a recording of a real run. It refuses every write. Refresh it with
`node scripts/record-demo.mjs` and `./scripts/publish-demo.sh`.

## 6. Testing

```powershell
cd backend;      .\.venv\Scripts\python -m pytest
cd demo-service; ..\backend\.venv\Scripts\python -m pytest tests
cd frontend;     npm test
```

| Suite | Count | What it proves |
| --- | --- | --- |
| Backend (pytest) | 85 | webhook to database to state machine to agent to validation to recovery to verification, with test doubles for Prometheus, Loki and Kubernetes |
| Demo service (pytest) | 32 | each site's browse, cart, payment and booking logic, scoped failures, synthetic traffic |
| Frontend (Vitest) | 29 | pages, the approval flow, filters, the replay adapter |
| Real-stack end-to-end | 1 (13 steps) | a real Prometheus fires, a real incident is raised, approved, recovered and verified on kind |

The unit tests prove the logic. Only the real-stack run proves that Prometheus and Alertmanager actually fired.

## 7. Design decisions worth explaining

1. **The model can reason but cannot act.** All state changes are deterministic code, so a bad model output cannot break production.
2. **A short list of fixed actions** instead of free-form commands, so the worst case is bounded and testable.
3. **Verify, do not assume.** Resolved means the numbers are healthy, not that a command exited cleanly.
4. **Real signals only.** Incidents come from real alerts; the UI never fabricates operational data.
5. **Fail closed.** No Kubernetes, no scope match or no approval means no action.
6. **Per-service isolation.** The `service` label runs through metrics, logs, alerts, incidents, RBAC and the UI.

## 8. Known limitations

- Verified on one machine (Windows with Docker Desktop).
- No authentication or roles; approvers self-identify by name (planned for Phase 2).
- After a failed restart the agent may propose a rollback to the previous revision even when that revision is itself the
  simulated bad release. Verification catches it and marks the incident **failed**, but the proposal logic could be
  smarter about which revision is safe.
- The LLM path has not been exercised against a live provider.
- The sites use sample data and an injected database timeout.
