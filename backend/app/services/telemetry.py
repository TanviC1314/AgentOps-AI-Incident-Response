"""Read-only telemetry functions shared by REST endpoints and agent tools. Each raises IntegrationError on failure."""
from app.integrations.http import IntegrationError
from app.integrations.registry import get_clients
from app.services import catalog


def service_health(service: str | None = None) -> dict:
    """Direct probe + Prometheus view + Kubernetes readiness. Sub-sources fail independently."""
    service = service or catalog.default_service()
    c = get_clients(service)
    out: dict = {"service": service}
    out["probe"] = c.demo.probe()
    try:
        m = c.prometheus.service_metrics(window="1m", service=service)
        out["prometheus"] = {k: m[k] for k in ("up", "healthy_instances", "unhealthy_instances", "versions")}
    except IntegrationError as exc:
        out["prometheus"] = {"error": exc.as_dict()}
    try:
        pods = c.cluster.list_pods()
        out["kubernetes"] = {"pods_total": len(pods), "pods_ready": sum(1 for p in pods if p["ready"])}
    except IntegrationError as exc:
        out["kubernetes"] = {"error": exc.as_dict()}
    ready = out["probe"].get("ready", {}).get("status_code") == 200
    prom_ok = (out["prometheus"].get("unhealthy_instances") in (0, 0.0)) if "error" not in out["prometheus"] else None
    out["healthy"] = bool(ready and prom_ok is not False)
    return out


def service_metrics(window: str = "1m", version: str | None = None, service: str | None = None) -> dict:
    service = service or catalog.default_service()
    return get_clients(service).prometheus.service_metrics(window=window, version=version, service=service)


def recent_logs(minutes: int = 10, limit: int = 100, levels: list[str] | None = None, service: str | None = None) -> dict:
    service = service or catalog.default_service()
    return get_clients(service).loki.query_logs(service, minutes, limit, levels)


def kubernetes_pods(service: str | None = None) -> list[dict]:
    return get_clients(service).cluster.list_pods()


def deployment_status(service: str | None = None) -> dict:
    return get_clients(service).cluster.get_deployment()


def deployment_history(service: str | None = None) -> list[dict]:
    return get_clients(service).cluster.rollout_history()
