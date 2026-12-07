# AgentOps: 10-minute presentation and walkthrough

**One sentence:** AgentOps watches running services, investigates an outage with real metrics and logs, proposes a fix,
waits for a person to approve it, applies it, and only calls it resolved after live checks pass.

Deeper reading for questions: [HOW_IT_WORKS.md](HOW_IT_WORKS.md). Run instructions: [DEMO.md](DEMO.md).

## Timing at a glance

| Time | Slide | What you do |
| --- | --- | --- |
| 0:00 – 0:45 | 1. The problem | talk |
| 0:45 – 1:30 | 2. The idea | talk |
| 1:30 – 3:00 | 3. Architecture | talk, then **trigger the failure** (see note) |
| 3:00 – 3:45 | 4. The three demo sites | show the sites working |
| 3:45 – 7:30 | 5. Live demo | break a site, show the incident, approve, recover |
| 7:30 – 8:30 | 6. Safety guardrails | talk |
| 8:30 – 9:15 | 7. What is verified, what is not | talk |
| 9:15 – 10:00 | 8. Close | talk, take questions |

**The trick that keeps you on time:** an alert takes about 1 to 2 minutes to appear (Prometheus has to see the errors
first). Trigger the failure at the end of slide 3 and keep talking. By the time you reach the live demo the incident is
already waiting for approval, so you never stand in silence.

## Before you go on (5 minutes, do it earlier)

```powershell
./scripts/kind-setup.ps1
docker compose -f docker-compose.yml -f docker-compose.k8s.yml up -d --build
```

1. Dashboard opens: http://localhost:3000 (or the port you set in `.env`). *Demo Websites* shows three sites, all **Healthy**.
2. Open **ShopFlow** (http://localhost:8011) in a second browser tab. Add one item to the cart so a cart already exists.
3. Nothing waiting on *Recovery Approvals*. If there is, approve it, then press *Reset to normal* on the site's page.
4. Put the dashboard and the shop side by side, or keep two tabs ready.

**Backup if the live stack fails:** open the hosted read-only dashboard,
https://tanvic1314.github.io/AgentOps-AI-Incident-Response/ (recorded from a real run), and walk the same story through
*Incidents → an incident → Recovery Approvals*. Say plainly that it is a recording of a real run.

---

## Slide 1: The problem (0:00 – 0:45)

**On screen:** "When production breaks at 2 a.m."

> When a service breaks, the on-call engineer repeats the same loop. Read the alert. Open the dashboards. Search the logs.
> Check what was deployed last. Decide: restart, roll back, or scale. Then check it actually worked. Most of that is
> gathering evidence, and it is slow and error-prone when you are tired. The risky part, deciding to change production,
> should stay with a human. The rest should not.

## Slide 2: The idea (0:45 – 1:30)

**On screen:** four verbs: **Detect → Investigate → Approve → Recover & verify**

> AgentOps automates the evidence gathering and the verification, and keeps a person in charge of the decision.
> Prometheus detects. An agent investigates using real tools: metrics, logs, Kubernetes state, deployment history. It
> proposes one action from a short fixed list. A human approves. The system executes it and then re-measures the service.
> The incident is only marked resolved if live metrics are healthy. Every step is written to an audit log.

If asked "is it an LLM?": *the default diagnosis is a deterministic rule engine, so it works with no API key. An LLM can
write the explanation, but it can never change an incident's state or run anything.*

## Slide 3: Architecture (1:30 – 3:00)

**On screen:** the diagram below (it is also in the README).

```
 Demo sites ──metrics──▶ Prometheus ──alert──▶ Alertmanager ──webhook──▶ AgentOps API (FastAPI)
 (ShopFlow, PayFlow,       ▲                                              │ creates incident (PostgreSQL)
  BookEase on Kubernetes)  │                                              ▼
        │ logs ──▶ Promtail ──▶ Loki                              Redis queue ──▶ Worker
        │                        ▲                                              │
        │                        └────────── agent tools ◀──────────────────── Investigation agent
        │                                   (metrics, logs, pods, deployments)    │ diagnosis + ONE proposed action
        │                                                                          ▼
        │                                                              Safety validation
        │                                                                          ▼
        │◀──── restart / rollback / scale (restricted service account) ◀── Human approval ◀── Dashboard (React)
        │                                                                          
        └──────────── Verification: re-measure until healthy, then resolve ────────┘
```

> Left to right. The three demo sites run in Kubernetes and expose metrics and JSON logs. Prometheus evaluates alert
> rules and Alertmanager sends a webhook to the AgentOps backend. The backend stores an incident in PostgreSQL and puts
> an investigation job on a Redis queue. A worker runs the agent, which calls read-only tools against Prometheus, Loki
> and Kubernetes, and ends with a diagnosis and one proposed action. That proposal goes through safety validation and
> then waits for a human on the dashboard. On approval the recovery engine acts through a Kubernetes service account that
> can only touch the demo namespace, and verification decides whether the incident is resolved.

**Then, before slide 4:** switch to the dashboard → *Demo Websites* → **ShopFlow** → *Failure simulator* → press
**Trigger** on *Checkout service unavailable*. Say nothing about it yet; go to slide 4.

## Slide 4: The three demo sites (3:00 – 3:45)

**On screen:** the three sites side by side (screenshots, or the live tabs).

> To have something real to break, I built three small sites that each look like their own product. ShopFlow is an online
> shop, PayFlow is a business payments app, BookEase is a booking site. Same codebase, three deployments, and the service
> name on every metric, log and alert keeps them separate. Breaking one never touches another. When one fails, it fails
> the way a customer would see it: checkout shows an error panel, a payment is declined, a reservation is unavailable.

**Do:** in the shop tab, browse to a product, **Add to cart**, open the cart. If the failure is already live, this is the
moment to go to checkout (next slide).

## Slide 5: Live demo (3:45 – 7:30)

Follow these steps. Each has a line to say.

| ~Time | Do | Say |
| --- | --- | --- |
| 3:45 | In the shop tab: **Checkout → fill the form → Place order**. | "Checkout was fine a minute ago. Now it fails." |
| 4:00 | Point at the red panel: *Checkout is temporarily unavailable*, reference id, "you have not been charged", cart still there. | "A customer sees a normal error with a reference, not a stack trace. Their cart is safe." |
| 4:20 | Dashboard → **Overview**. Point to *Active incidents* and the service health table (ShopFlow red, the others green). | "Only ShopFlow is affected. PayFlow and BookEase stay healthy." |
| 4:45 | **Incidents** → open the new ShopFlow incident (*HighErrorRate*). Show the **Lifecycle** bar (Detected, Investigated, Approved, Recovered, Verified). | "Prometheus raised this alert, not me. The agent already investigated." |
| 5:15 | Scroll to **Diagnosis and evidence**. Read one line of Prometheus evidence (5xx ratio) and one of Loki (*Checkout service unavailable: connection to order-service refused*). | "Every claim links to evidence: the alert, the metrics, a direct probe, and the actual log lines." |
| 6:00 | Show **Recommended action** (`restart_pods`, risk medium) and expand *Parameters · safety validation passed*. | "The agent proposes one action from a fixed list. Five safety checks ran before a human even sees it." |
| 6:30 | Click **Approve & execute**. | "Nothing runs until a person approves. I am approving now." |
| 6:45 | Watch status go *recovering* then *resolved*; show the verification checks. | "It does not trust that the restart worked. It re-measures error rate and latency twice in a row." |
| 7:15 | Back to the shop tab → **Place order** again. It succeeds and shows the confirmation. | "Same click, now it works. The cart survived the restart." |

**If recovery is slow:** verification can take up to about 2.5 minutes. Say "this is the part that makes it trustworthy:
it is waiting for real numbers", and move on to slide 6. Return to the incident at the end.

**If the incident has not appeared yet:** the alert needs the error rate above 20% for 30 seconds, and traffic has to
flow. Click **Place order** a few more times in the shop, or open *Prometheus → Alerts* (http://localhost:9090/alerts) to
show it pending. Keep talking through the diagnosis page of an older resolved incident meanwhile.

## Slide 6: Safety guardrails (7:30 – 8:30)

**On screen:** five bullets.

- **Fixed actions only:** `restart_pods`, `rollback_deployment`, `scale_deployment`. No arbitrary commands, ever.
- **Human approval:** medium and high risk actions never run without a person. A rollback is high risk, a restart medium.
- **Scoped access:** the namespace and deployment are fixed in code, not parameters, and the Kubernetes role is limited to the demo namespace and named deployments.
- **The model cannot act:** an LLM, if enabled, only writes text. State changes are made by deterministic code.
- **Honest outcomes:** resolved only after verification. If verification fails, the incident is marked **failed**, not recovered, and everything is in the audit log.

> I want to be clear about the last one. During testing, a restart did not fix a bad release. Verification caught it and
> the incident was correctly marked failed instead of falsely reported as recovered. That is the behaviour I want.

## Slide 7: What is verified, and what is not (8:30 – 9:15)

**On screen:** two columns.

| Verified | Not verified / known limits |
| --- | --- |
| Full flow on a real Docker Desktop + kind stack: alert, webhook, investigation, approval, recovery, verification | Only tested on one Windows machine |
| All three sites: bad deployment, database timeout, unhealthy instance, latency, error rate | The other site-specific scenarios not all re-run after the redesign |
| After the redesign: ShopFlow checkout, PayFlow payment, BookEase reservation failures, each recovered through approval | No login or roles yet; approvers just type a name (Phase 2) |
| 85 backend, 32 demo-service, 29 frontend tests, and a real-stack end-to-end test | The LLM path against a live provider is untested |

> The site data is sample data held in memory, and the database timeout is injected inside the app because the sites have
> no real database. The failures, metrics, logs, alerts, rollbacks and restarts are real.

## Slide 8: Close (9:15 – 10:00)

> To recap: Prometheus detects, an agent investigates with real evidence, a human approves, a restricted engine acts, and
> verification decides the outcome. The design choice I am proudest of is the boundary: the AI can reason but cannot act,
> and nothing is called fixed until the numbers say so. Next steps are authentication and roles, Slack or email
> notifications, and more recovery actions. Happy to take questions or go deeper on any part.

---

## Likely questions (short answers)

| Question | Answer |
| --- | --- |
| Why not let it fix things automatically? | Changing production is a human decision. Low-risk actions could be auto-approved later; today medium and high always need a person. |
| What if the agent is wrong? | It proposes one action from a fixed list; validation checks it; a human reads the evidence; verification catches a fix that did not work, and the incident is marked failed. |
| Where does the LLM fit? | Optional. Default is a rule engine over the evidence, so it works offline. The model only improves the explanation and never sets state. |
| Is the data real? | Metrics, logs, alerts and recoveries come from a real run. The sites' products and transactions are sample data. The hosted page replays a recording and says so. |
| How does it know which service broke? | Every metric, log and alert carries a service name. Alerts become incidents for that service only, and only services in the catalogue can be acted on. |
| What happens if the backend restarts mid-incident? | Interrupted investigations are re-queued; interrupted recoveries fail safely and are never re-executed. |
| How would you scale it? | The backend is a modular monolith with a Redis-backed worker, so workers scale horizontally; the next step is multi-cluster and authentication. |
| Why Kubernetes? | Rollback, restart and scale are real Kubernetes operations, and RBAC lets me prove the agent can only do what I allow. |

## Controls cheat sheet

| Where | What |
| --- | --- |
| Dashboard | http://localhost:3000 (or your `.env` port) |
| ShopFlow / PayFlow / BookEase | http://localhost:8011 / 8012 / 8013 |
| Prometheus alerts | http://localhost:9090/alerts |
| Break a site | *Demo Websites → site → Failure simulator → Trigger* |
| Put it back | *Reset to normal* on the same page |
| Approve | *Incidents → incident → Approve & execute*, or *Recovery Approvals* |
| Scenarios per site | ShopFlow: product API 500, checkout unavailable, search slow, inventory mismatch, server unhealthy, failed deployment. PayFlow: payment 500, payment latency, database timeout, transactions unhealthy, repeated payment failures, failed deployment. BookEase: availability 500, booking slow, reservation unavailable, database timeout, booking unhealthy, failed deployment. |
