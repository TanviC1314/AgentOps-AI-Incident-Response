# AgentOps — AI Incident Response & Safe Rollback Platform

AgentOps receives **real alerts** from Prometheus/Alertmanager, investigates them with a
**LangGraph** agent that calls **real tools** (Prometheus, Loki, Kubernetes, PostgreSQL), proposes a
recovery action, asks a human for approval when the risk requires it, executes only predefined and
validated actions, **verifies** the result against explicit criteria, and records everything in an audit log.

It is not a chatbot. The LLM never supplies operational facts and never changes workflow state.

**[Open the live demo](https://tanvic1314.github.io/AgentOps-AI-Incident-Response/)** (read-only: the real dashboard replaying data
recorded from a real run; nothing to install). To run it live, follow **[docs/DEMO.md](docs/DEMO.md)**.
The *Public Incidents* page adds real outages from the GitHub, npm and Docker status pages, kept separate from AgentOps' own incidents.

![Incident detail: a ShopFlow checkout failure detected and investigated, with evidence, waiting for approval](docs/screenshots/incident.png)

> **Status: Phase 1 works end to end.** On 2026-12-05 the full Docker Compose + kind stack ran the whole workflow: faulty
> release, Prometheus alert, Alertmanager webhook, investigation, human approval, Kubernetes rollback, verification.
> The same day all three demo websites passed it too: a bad deployment on each, plus database timeout, unhealthy instance,
> high latency and high error rate spread across them. The dashboard and the three sites were then redesigned and the
> new site-specific failures re-checked on the live stack (see [verification](#what-has-and-has-not-been-verified)).
> Backend (85), demo service (32), frontend (29) and the real-stack end-to-end test pass. See
> [what has and has not been verified](#what-has-and-has-not-been-verified) and [known limitations](#known-limitations).

## Problem statement

On-call engineers lose minutes to the same loop: read the alert, check dashboards, grep logs, look at the last
deployment, decide between restart / rollback / scale, then confirm the fix worked. AgentOps automates the evidence
gathering and verification while keeping a human in the loop for anything risky, and makes every step auditable.

## Architecture

```mermaid
flowchart LR
  subgraph Workload
    DS[demo-service<br/>FastAPI + /metrics + JSON logs]
    K8S[(Kubernetes<br/>kind: agentops-demo)]
  end
  DS -->|scrape| PROM[Prometheus<br/>rules]
  DS -->|stdout| PT[Promtail] --> LOKI[Loki]
  PROM -->|firing| AM[Alertmanager]
  AM -->|webhook v4| API
  subgraph AgentOps[AgentOps modular monolith]
    API[FastAPI routers] --> SVC[services: incidents, alerts, approvals, audit]
    SVC --> PG[(PostgreSQL)]
    SVC -->|enqueue| REDIS[(Redis)]
    REDIS --> WORKER[worker]
    WORKER --> AGENT[LangGraph agent]
    AGENT -->|tools| PROM
    AGENT -->|tools| LOKI
    AGENT -->|tools| K8S
    AGENT -->|proposal| VAL[safety validation]
    VAL --> APPROVAL{human approval?}
    APPROVAL --> REC[recovery engine]
    REC -->|restricted SA| K8S
    REC --> VER[verification]
    VER --> PG
  end
  UI[React dashboard] --> API
  GRAF[Grafana] --> PROM
  GRAF --> LOKI
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). A step-by-step explanation of how it all works is in
[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md), and a timed 10-minute talk with a live-demo script is in
[docs/PRESENTATION.md](docs/PRESENTATION.md).

## Demo Websites

Three small applications to break on purpose, each its own Kubernetes deployment and its own service name in metrics,
logs, alerts and incidents. Each looks and behaves like its own kind of product:

| Website | Looks like | What works | Local URL |
| --- | --- | --- | --- |
| **ShopFlow** (`shopflow`) | an online shop | browse, search, filter, wishlist, product pages, cart with quantities, checkout and confirmation | http://localhost:8011 |
| **PayFlow** (`payflow`) | a business payments app | balance and spend overview, searchable transaction history, payment details, send payment | http://localhost:8012 |
| **BookEase** (`bookease`) | a booking site | destination and date search, listings, rooms and availability, reservation summary, confirmation, bookings | http://localhost:8013 |

Open **Demo Websites** in the dashboard, pick one, and use its **Failure simulator**. Each site has failures that read
naturally to a customer, for example *checkout unavailable* or *search slow* on ShopFlow, *payment returns 500* or
*repeated payment failures* on PayFlow, *reservation unavailable* or *availability 500* on BookEase, plus *database
timeout*, *unhealthy instance* and *failed deployment*. The failure appears inside that application's own workflow (an
error panel on the checkout, payment or reservation step, not a pop-up) and affects only that application. The same
pipeline as above then detects it, investigates, asks for approval, recovers and verifies it.

What is real and what is not: requests, errors, latency, logs, metrics, alerts, rollbacks and pod restarts are real. The
catalogue content (products, transactions, slots) is static sample data held in memory, and the database timeout is
injected inside the application, because the sites have no database of their own. The websites need Mode B (Kubernetes);
the hosted page cannot run them.

They share one codebase and image ([`demo-service/`](demo-service/), selected by `SERVICE_NAME`). Only the services listed
in [`backend/app/services/catalog.py`](backend/app/services/catalog.py) and the RBAC `resourceNames` can ever be acted on.

## Technology stack

| Area | Tech |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Recharts, React Router, Axios, Vitest + React Testing Library |
| Backend | Python 3.11, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, PostgreSQL |
| Agent | LangGraph, configurable LLM (OpenAI-compatible or Anthropic), structured output, deterministic fallback |
| Observability | Prometheus, Alertmanager, Grafana, Loki, Promtail, OpenTelemetry (OTLP) |
| Infra | Docker, Docker Compose, Kubernetes (kind), Redis |
| Tests | pytest, Vitest, an opt-in real-stack e2e test |

## Data sources — where the facts come from

| Source | What it provides | Used by |
| --- | --- | --- |
| **demo-service** | Real activity: HTTP traffic, `/metrics`, structured JSON logs, controllable faults | everything below |
| **Prometheus** | Metrics (requests, errors, latency, CPU/memory, health, version) and the **alert rules** | `get_service_metrics`, verification |
| **Alertmanager** | Routes firing alerts to `POST /api/v1/alerts/webhook` | incident creation |
| **Loki** | Structured logs (timestamp, service, level, request id, incident id, version, exception) | `get_recent_logs` |
| **Kubernetes** | Pods, restarts, image versions, deployment status and rollout history (namespace `agentops-demo` only) | `get_kubernetes_pods`, `get_deployment_status`, `get_deployment_history`, recovery |
| **PostgreSQL** | Incidents, alerts, agent executions, tool calls, proposals, approvals, recovery actions, snapshots, audit log | persistence, `get_previous_incidents` |
| **Redis** | Background investigation/execution queue, distributed locks, idempotency keys | worker |
| **LLM** | Reasons over evidence collected by tools. **Not** a source of operational facts | analysis node only |

If a source is unavailable the tool returns a **structured error**, the investigation records a *data gap*, and
nothing is fabricated. Example: with Loki down, no log evidence appears in the diagnosis; it lists
`get_recent_logs: loki unavailable ...` under "data gaps".

## Alert generation workflow

1. The failure simulator genuinely changes `demo-service` (latency, 5xx responses, readiness) or rolls a faulty
   release (`2.0.0`, `BAD_RELEASE=true`) to the Kubernetes deployment.
2. Prometheus scrapes the new behaviour; rules in [`infra/prometheus/rules/demo-service.yml`](infra/prometheus/rules/demo-service.yml)
   fire per service: `HighErrorRate`, `HighLatency`, `ServiceUnavailable`, `UnhealthyInstances`, `DatabaseTimeout`.
3. Alertmanager POSTs to the AgentOps webhook, which validates the payload (Pydantic), stores the alert, creates or
   attaches to the service's active incident, and queues an investigation. Webhook redelivery is idempotent
   (`fingerprint + startsAt` unique; Redis idempotency key).

The dashboard cannot create alerts or incidents; only the simulator (which changes the *service*) exists.

## AI agent workflow (LangGraph)

```
inspect_alert → collect_metrics → collect_logs → collect_kubernetes → check_health → previous_incidents → analyze → propose | finish
```

* Fixed topology in code; the LLM cannot add tools, skip steps, or change incident state.
* Tools (all persisted with input, output, status and duration; see `GET /api/v1/agent/tools`):
  `get_service_health`, `get_service_metrics`, `get_recent_logs`, `get_kubernetes_pods`, `get_deployment_status`,
  `get_deployment_history`, `get_previous_incidents`, `propose_recovery_action`. There is **no shell tool**.
* **Evidence is generated by code** from tool results (ids `E1…`). The LLM may only cite those ids.
* Output (`Diagnosis`): incident summary, observed symptoms, evidence, root cause (**confirmed** vs **hypothesis**),
  hypotheses, confidence, recommended action, risk assessment, verification criteria, data gaps.
* Without `LLM_API_KEY` (or when the LLM errors, returns bad JSON, cites missing evidence, or proposes an unsafe
  action) the **deterministic rule engine** produces the diagnosis. The incident workflow is unaffected.

## Recovery workflow

`propose → safety validation → (approval) → pre-checks + snapshot → execute → wait for rollout → verify → resolve | escalate | fail`

* Allowed actions only: `restart_pods {scope}`, `rollback_deployment {target_revision|target_version}`,
  `scale_deployment {replicas}` (bounded by `MIN_REPLICAS`/`MAX_REPLICAS`).
* Risk: rollback = high, restart = medium, scale-up = low. Risks listed in `REQUIRE_APPROVAL_FOR_RISK`
  (default `medium,high`) wait in `awaiting_approval`; low risk is auto-approved by policy (still audited).
* Rollback pre-checks: target exists in rollout history, differs from current, version known; current and target
  version/revision are recorded before acting. Parameters are re-validated right before execution.
* Verification (polled, N consecutive passes required): rollout complete, expected version, all pods ready, `/ready`
  probe, Prometheus `up`, no unhealthy instances, 5xx ratio ≤ `VERIFY_MAX_ERROR_RATE`, p95 ≤ `VERIFY_MAX_P95_LATENCY_SECONDS`.
  **Missing data fails the check.** Only a passing verification resolves the incident.
* If a restart/scale fails verification, a **rollback proposal** is created and waits for approval. If a rollback fails
  verification, the incident is marked `failed` and **automated actions stop**.

Incident states: `open → investigating → awaiting_approval → recovering → resolved | failed` (enforced in
`services/incidents.py`; invalid transitions return 409).

## Safety design

* Predefined actions + Pydantic parameter models with `extra=forbid`; no free-form commands anywhere.
* Kubernetes access via a **namespace-scoped Role** ([`k8s/40-rbac.yaml`](k8s/40-rbac.yaml)): no ClusterRole, no
  secrets, no exec, no create/delete of deployments. The backend uses a service-account token kubeconfig, never admin
  credentials; `scripts/kind-setup.*` prints `kubectl auth can-i` proofs.
* The namespace is fixed in configuration and the deployment follows the incident's service, which must be in the service
  catalog; neither is a parameter of an action.
* Human approval for medium/high risk; approvals/rejections recorded and shown on the timeline.
* Distributed lock: one recovery per deployment at a time. Timeouts and bounded retries on every external call.
* Fail closed: Kubernetes unreachable ⇒ proposal blocked; verification data missing ⇒ check fails.
* Audit log for alert intake, investigation, proposals, decisions, execution, verification, simulator use.
* LLM output is schema-validated, citations checked, "confirmed" claims without evidence are downgraded, and its action
  must pass the same safety validation as any other.

## Installation

Prerequisites: Docker Desktop, Python 3.11, Node 20+. For recovery actions also `kind` and `kubectl`.

### Mode A — Docker Compose only (alerts, incidents, investigation, dashboards)

```powershell
copy .env.example .env      # optional; compose has safe local defaults
docker compose up -d --build
```

| Service | URL |
| --- | --- |
| Dashboard | http://localhost:3000 |
| Backend API / Swagger | http://localhost:8000/docs |
| demo-service | http://localhost:8001 |
| Prometheus / Alertmanager | http://localhost:9090 / http://localhost:9093 |
| Grafana (admin/admin) | http://localhost:3001 |
| Loki | http://localhost:3100 |

In this mode `get_kubernetes_*` tools return structured errors and recovery proposals are **blocked** (the
incident is handed to a human). That is the intended fail-closed behaviour.

### Mode B — Compose + Kubernetes (full workflow incl. rollback)

Runs the demo workload in a kind cluster; the monitoring stack and AgentOps stay in Compose.

```powershell
./scripts/kind-setup.ps1        # (Linux/macOS: ./scripts/kind-setup.sh)
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --build
```

| Runs in Docker Compose | Runs in Kubernetes (kind, namespace `agentops-demo`) |
| --- | --- |
| backend, frontend, PostgreSQL, Redis, Prometheus, Alertmanager, Loki, Promtail, Grafana | demo-service, shopflow, payflow, bookease, Promtail DaemonSet, restricted RBAC |

If a host port is already taken, set `FRONTEND_PORT`, `POSTGRES_PORT`, `BACKEND_PORT` etc. in `.env`. Ports bind to localhost only.

The kind cluster publishes the demo service on host port 8001 and the websites on 8011 to 8013 (Prometheus scrapes
`host.docker.internal`). A cluster created before the websites existed lacks those mappings: delete it with
`kind delete cluster --name agentops` and run the setup script again.
Docker Desktop is assumed for `host.docker.internal`.

### Try it

1. Open **Demo Websites**, pick a site and **Open website** (new tab). Browse, add to the cart or start a payment.
2. Back in AgentOps, use the **Failure simulator** (for example *Checkout service unavailable* on ShopFlow). Try the
   same step on the site: it now fails in place with a reference id.
3. Wait ~1–2 minutes: Prometheus fires, Alertmanager delivers, an incident appears for that site only.
4. Open the incident → read the metrics, logs and diagnosis → **Approve & execute**.
5. Watch recovery and verification on the incident page; resolved only after verification passes. Retry the step on the
   site: it works again. *Reset to normal* restores the baseline at any time.

### Local development without Docker

```powershell
cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt
$env:DATABASE_URL="sqlite:///./dev.db"; .\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\uvicorn app.main:app --port 8000
# demo service:  cd demo-service; uvicorn app.main:app --port 8001
# frontend:      cd frontend; npm install; npm run dev    (http://localhost:5173)
```

## Environment variables

See [`.env.example`](.env.example). Key ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `REDIS_URL` | PostgreSQL / Redis (`REDIS_URL=memory://` uses the in-process queue) |
| `PROMETHEUS_URL`, `LOKI_URL`, `DEMO_SERVICE_URL` | telemetry sources |
| `KUBERNETES_ENABLED`, `KUBERNETES_NAMESPACE`, `KUBERNETES_DEPLOYMENT`, `KUBECONFIG_PATH` | cluster access (restricted kubeconfig) |
| `LLM_PROVIDER` (`openai`\|`anthropic`), `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` | optional LLM; empty key ⇒ deterministic analysis |
| `REQUIRE_APPROVAL_FOR_RISK`, `MIN_REPLICAS`, `MAX_REPLICAS` | safety policy |
| `VERIFY_*`, `ROLLOUT_TIMEOUT_SECONDS` | verification thresholds and timeouts |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | export traces over OTLP/HTTP when set |

## API documentation

Interactive docs: `http://localhost:8000/docs`. All routes are under `/api/v1`; errors share the shape
`{"error": {"code", "message", "details", "request_id"}}`; list endpoints are paginated (`page`, `page_size`).

| Area | Endpoints |
| --- | --- |
| Incidents | `GET /incidents` (status/severity filters), `GET /incidents/{id}`, `GET /incidents/{id}/timeline`, `POST /incidents/{id}/investigate` |
| Alerts | `POST /alerts/webhook` (Alertmanager v4), `GET /alerts` |
| Agent | `GET /agent/tools`, `GET /agent/executions`, `GET /agent/executions/{id}` |
| Recovery | `GET /recovery/proposals`, `POST /recovery/proposals/{id}/approve\|reject`, `GET /recovery/actions` |
| Telemetry | `GET /service/health`, `GET /service/metrics`, `GET /logs`, `GET /kubernetes/pods`, `GET /kubernetes/deployment`, `GET /deployments/history`, `GET /deployments/snapshots` |
| Websites | `GET /websites`, `GET /websites/{name}` |
| Simulation | `GET /simulations`, `POST /simulations/{high_latency\|high_error_rate\|unhealthy_instances\|database_timeout\|failed_deployment}?service=`, `POST /simulations/reset?service=` |
| Other | `GET /audit-logs`, `GET /stats/overview`; unversioned: `/health`, `/ready`, `/metrics` |

Observability of AgentOps itself: structured JSON logs with request/incident/execution ids, `/metrics`
(`agentops_incidents_*`, `agentops_investigation_duration_seconds`, `agentops_recovery_duration_seconds`,
`agentops_tool_calls_total`, `agentops_service_error_rate` — the last one is refreshed from Prometheus on every scrape),
OpenTelemetry spans around investigations, tools and recoveries, and the Grafana dashboard *AgentOps – Service Health & Monitoring*.

## Testing

```powershell
cd backend;      .\.venv\Scripts\python -m pytest            # 85 tests
cd demo-service; ..\backend\.venv\Scripts\python -m pytest tests   # 32 tests
cd frontend;     npm test                                    # 29 tests
```

Backend tests (85) cover the full webhook → DB → state machine → LangGraph agent → validation → recovery → verification
path with **test doubles for Prometheus/Loki/Kubernetes** (`backend/tests/fakes.py`), plus:
- Startup reconciliation: interrupted investigations are re-queued; interrupted recoveries fail safely (never re-executed).
- `/metrics` endpoint: service error rate gauge is set from Prometheus; survives Prometheus being unavailable.
- Static infra checks: k8s manifests stay in `agentops-demo`, RBAC has no ClusterRole/wildcards/secrets, kind config lives in `kind/`.

They prove the logic, not that a real Prometheus fired.

**Real-stack end-to-end test** (13 steps from simulated failure to audit log; skipped unless enabled):

```powershell
./scripts/kind-setup.ps1
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --build
$env:AGENTOPS_E2E = "1"; backend\.venv\Scripts\python -m pytest tests/e2e -v -s
```

### What has and has not been verified

| Verified | Not yet verified |
| --- | --- |
| Real stack (Docker Desktop, Windows): Prometheus rules fire, Alertmanager delivers, Loki ingests, agent investigates | Linux/macOS hosts |
| kind cluster: RBAC restrictions, real rollback, verification, end-to-end test | PostgreSQL migration downgrade |
| ShopFlow, PayFlow, BookEase: bad deployment, database timeout, unhealthy instance, latency and error rate, each resolved and verified, with no incident on another service | Every site-specific scenario (see below) on every website |
| After the redesign, in the browser on the live stack: ShopFlow *checkout unavailable*, PayFlow *payment 500* and BookEase *reservation unavailable* each failed in the site's own workflow, raised a Prometheus incident for that site only, and were approved from the dashboard and recovered | Mobile layouts of ShopFlow and BookEase; the other site-specific scenarios |
| Fail-closed behaviour without Kubernetes; all unit/integration tests | The LLM path against a live provider |

## Screenshots

| Overview | Demo websites | Recovery approval |
| --- | --- | --- |
| ![Overview](docs/screenshots/overview.png) | ![Demo websites](docs/screenshots/websites.png) | ![Approvals](docs/screenshots/approvals.png) |

| ShopFlow | PayFlow | BookEase |
| --- | --- | --- |
| ![ShopFlow](docs/screenshots/shopflow.png) | ![PayFlow](docs/screenshots/payflow.png) | ![BookEase](docs/screenshots/bookease.png) |

![System health](docs/screenshots/health.png)

All screenshots and the live demo come from a real run. To refresh them: run Mode B, then `node scripts/record-demo.mjs`
and `./scripts/publish-demo.sh`.

## Known limitations

* Verified on one machine (Windows + Docker Desktop) only.
* kind cluster config lives in `kind/kind-config.yaml` (moved out of `k8s/` so `kubectl apply -f k8s/` does not try to apply it as a Kubernetes manifest).
* No authentication/RBAC in the API or UI (Phase 2); approvers self-identify by name. Run on localhost only.
* A fixed list of monitored services, single replica each (fault state is per pod).
* Simulation admin token is a demo default; the demo-service admin API must not be exposed.
* Verification uses 30s Prometheus rate windows and a settle delay, so recovery takes ~1–2 minutes by design.
* `failed_deployment` and every recovery action need Kubernetes; Compose-only mode is investigate-and-escalate.
* The LLM path is exercised only against mocked HTTP responses, not a live provider.
* Backend tests use SQLite; PostgreSQL is exercised only by the real-stack run.
* Alertmanager alert `groupKey`/`send_resolved` handling is covered by payload tests only.
* On Windows/SQLite a ~5s delay between enqueue and worker start was observed (SQLite busy timeout); not seen as a design issue on PostgreSQL but not measured.

## Phase 2 roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md): multi-agent investigation, RAG over runbooks, similar-incident retrieval,
advanced root-cause analysis, anomaly detection, canary analysis, AWS + Terraform, GitHub Actions CI/CD, multi-service
dependency graph, Slack, advanced tracing, incident prediction, advanced RBAC.

## License

MIT
