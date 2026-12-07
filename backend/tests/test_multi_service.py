"""One pipeline, several services: telemetry, investigation and recovery must follow the incident's service only."""
import httpx
import pytest

from app.agent import analysis as A
from app.config import get_settings
from app.integrations.registry import build_clients, get_clients, set_clients
from app.services import catalog, simulation
from tests.conftest import alert_payload
from tests.fakes import BAD_ERRORS, FakeCluster, FakeDemo, loki_transport, make_clients, prom_transport, scenario_prom


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    s = get_settings()
    for key, value in {"verify_settle_seconds": 0, "verify_poll_interval_seconds": 0, "verify_timeout_seconds": 0.2, "llm_api_key": ""}.items():
        monkeypatch.setattr(s, key, value)
    yield
    set_clients(None)


def drain(queue):
    from app.workers.worker import handle_job

    while queue.fallback.size():
        handle_job(queue.fallback.dequeue(0.01))


def install(service, queries):
    cluster = FakeCluster()
    healing = scenario_prom(cluster, BAD_ERRORS).handler

    def record(request: httpx.Request):
        queries.append(request.url.params.get("query", ""))
        return healing(request)

    clients = make_clients(prom=httpx.MockTransport(record), cluster=cluster)
    clients.service = service
    set_clients(clients, service)
    return cluster


def test_incident_is_investigated_and_recovered_on_the_affected_service_only(client, queue):
    queries: dict[str, list] = {"shopflow": [], "payflow": []}
    shop, pay = install("shopflow", queries["shopflow"]), install("payflow", queries["payflow"])

    r = client.post("/api/v1/alerts/webhook", json=alert_payload(service="shopflow", starts="2026-01-01T10:03:00Z"))
    iid = r.json()["created_incidents"][0]
    drain(queue)
    proposal = client.get(f"/api/v1/recovery/proposals?incident_id={iid}").json()["items"][0]
    assert proposal["action_type"] == "rollback_deployment" and shop.calls == []

    client.post(f"/api/v1/recovery/proposals/{proposal['id']}/approve", json={"decided_by": "t"})
    drain(queue)

    assert client.get(f"/api/v1/incidents/{iid}").json()["status"] == "resolved"
    assert shop.calls == [("rollback", 1)] and pay.calls == []
    assert queries["shopflow"] and not queries["payflow"]
    assert all('service="shopflow"' in q for q in queries["shopflow"])


def test_unlisted_service_gets_no_cluster_access(monkeypatch):
    monkeypatch.setattr(get_settings(), "kubernetes_enabled", True)
    cluster = build_clients("kube-dns").cluster
    with pytest.raises(Exception, match="not a managed service"):
        cluster.restart_pods("all")


def test_simulation_touches_only_the_selected_website(client):
    demos = {name: FakeDemo() for name in catalog.WEBSITES}
    for name, demo in demos.items():
        set_clients(make_clients(demo=demo), name)
    assert client.post("/api/v1/simulations/database_timeout?service=payflow").status_code == 202
    assert demos["payflow"].faults == [{"type": "db_timeout"}]
    assert not demos["shopflow"].faults and not demos["bookease"].faults
    assert client.post("/api/v1/simulations/high_latency?service=nope").status_code == 422


def test_reset_rolls_back_instead_of_releasing_again():
    cluster = FakeCluster()
    set_clients(make_clients(cluster=cluster))
    simulation.reset()
    assert cluster.calls[0] == ("rollback", 1)


def test_no_rollback_to_the_release_that_was_just_removed():
    """After a rollback the current ReplicaSet is older than its predecessor, which is the bad one."""
    history = [{"revision": 3, "version": "1.0.0", "created_at": "2026-01-01T09:00:00+00:00"},
               {"revision": 2, "version": "2.0.0", "created_at": "2026-01-01T09:20:00+00:00"}]
    from datetime import datetime

    sig = A.Signals(history=history, current={"revision": 3, "version": "1.0.0"},
                    alert_start=datetime.fromisoformat("2026-01-01T09:25:00+00:00"))
    assert sig.recent_deploy is False


def test_database_timeouts_are_diagnosed_from_metrics_and_logs():
    sig = A.Signals(alert_names={"DatabaseTimeout"}, error_ratio=0.9, db_timeouts=2.0, db_timeout_logs=5)
    result = A.deterministic_analysis(sig, {"metrics": "E1", "logs": "E2"}, type("I", (), {"service": "payflow"})())
    assert result.recommended_action.action_type.value == "restart_pods"
    assert result.root_cause.confirmed and "database" in result.root_cause.description


def test_websites_report_unreachable_rather_than_guessing(client):
    set_clients(make_clients(prom=prom_transport(fail=True), loki=loki_transport(fail=True)))

    class Down(FakeDemo):
        def probe(self):
            return {"health": {"status_code": None}, "ready": {"status_code": None}}

    for name in catalog.WEBSITES:
        set_clients(make_clients(prom=prom_transport(fail=True), demo=Down()), name)
    sites = client.get("/api/v1/websites").json()["websites"]
    assert [s["name"] for s in sites] == ["shopflow", "payflow", "bookease"]
    assert {s["status"] for s in sites} == {"unreachable"}
    assert sites[0]["url"] == "http://localhost:8011" and "error" in sites[0]["metrics"]
    assert client.get("/api/v1/websites/unknown").status_code == 404


def test_website_page_shows_its_own_investigation_approval_and_recovery(client, queue):
    install("shopflow", [])
    install("payflow", [])  # every site read in this test must stay off the network
    iid = client.post("/api/v1/alerts/webhook", json=alert_payload(service="shopflow", starts="2026-01-01T10:03:00Z")).json()["created_incidents"][0]
    drain(queue)

    page = client.get("/api/v1/websites/shopflow").json()
    assert page["active_incident"]["id"] == iid and page["active_incident"]["service"] == "shopflow"
    assert page["investigation"]["recommended_action"] == "rollback_deployment" and page["investigation"]["evidence"]
    assert page["recovery"] is None and page["pending_proposal_id"]

    client.post(f"/api/v1/recovery/proposals/{page['pending_proposal_id']}/approve", json={"decided_by": "t"})
    drain(queue)
    page = client.get("/api/v1/websites/shopflow").json()
    assert page["recovery"]["verification"]["passed"] and page["pending_proposal_id"] is None
    assert client.get("/api/v1/websites/payflow").json()["recent_incidents"] == []


def test_reset_restarts_pods_when_an_unready_site_cannot_be_reached():
    from app.integrations.http import IntegrationError

    class Unreachable(FakeDemo):
        def reset(self):
            raise IntegrationError("demo-service", "connection refused", "unavailable")

    cluster = FakeCluster()
    cluster.rollback(1)
    cluster.calls.clear()
    set_clients(make_clients(cluster=cluster, demo=Unreachable()), "bookease")
    assert "restarted_pods" in simulation.reset("bookease")
    assert [c[0] for c in cluster.calls] == ["restart_pods"]


def test_website_scenarios_are_scoped_and_belong_to_their_site(client):
    demos = {name: FakeDemo() for name in catalog.WEBSITES}
    for name, demo in demos.items():
        set_clients(make_clients(demo=demo), name)
    assert client.post("/api/v1/simulations/checkout_unavailable?service=shopflow").status_code == 202
    assert demos["shopflow"].faults[0]["scope"] == "checkout" and demos["shopflow"].faults[0]["status_code"] == 503
    assert client.post("/api/v1/simulations/checkout_unavailable?service=payflow").status_code == 422  # not a PayFlow scenario


def test_incidents_can_be_filtered_by_service(client):
    for service, fp in (("shopflow", "a"), ("payflow", "b")):
        client.post("/api/v1/alerts/webhook", json=alert_payload(service=service, fingerprint=fp))
    only = client.get("/api/v1/incidents?service=payflow").json()
    assert only["total"] == 1 and only["items"][0]["service"] == "payflow"


def test_settings_summary_exposes_policy_but_no_secrets(client):
    body = client.get("/api/v1/system/settings").json()
    assert body["safety"]["approval_required_for_risk"] == ["high", "medium"] and "restart_pods" in body["safety"]["actions_allowed"]
    text = str(body).lower()
    assert "token" not in text and "password" not in text and "api_key" not in text
    assert [s["name"] for s in body["monitored_services"]][1:] == ["shopflow", "payflow", "bookease"]
