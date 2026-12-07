"""Lazily-built clients for external systems, one set per monitored service; tests replace them via `set_clients`."""
from dataclasses import dataclass

from app.config import get_settings
from app.integrations.demo import DemoServiceClient
from app.integrations.kubernetes import ClusterClient, UnavailableCluster, build_cluster
from app.integrations.loki import LokiClient
from app.integrations.prometheus import PrometheusClient
from app.services import catalog


@dataclass
class Clients:
    prometheus: PrometheusClient
    loki: LokiClient
    demo: DemoServiceClient
    cluster: ClusterClient
    service: str = "demo-service"


_clients: dict[str, Clients] = {}
_overrides: dict[str | None, Clients] = {}


def build_clients(service: str) -> Clients:
    s = get_settings()
    kw = {"timeout": s.external_call_timeout_seconds, "retries": s.external_call_max_retries}
    deployment = catalog.deployment_for(service)
    # An unlisted service (e.g. an unexpected alert label) gets no cluster access at all.
    cluster = (build_cluster(s, deployment) if catalog.is_managed(service)
               else UnavailableCluster(s.kubernetes_namespace, deployment, f"'{service}' is not a managed service"))
    return Clients(
        prometheus=PrometheusClient(s.prometheus_url, **kw),
        loki=LokiClient(s.loki_url, **kw),
        demo=DemoServiceClient(catalog.internal_url(service) or "http://unmanaged.invalid", admin_token=s.demo_admin_token, **kw),
        cluster=cluster,
        service=service,
    )


def get_clients(service: str | None = None) -> Clients:
    service = service or catalog.default_service()
    override = _overrides.get(service) or _overrides.get(None)
    if override:
        return override
    if service not in _clients:
        _clients[service] = build_clients(service)
    return _clients[service]


def set_clients(clients: Clients | None, service: str | None = None) -> None:
    """Install test doubles for one service or (default) all of them; `None` clears everything."""
    if clients is None:
        _overrides.clear()
        _clients.clear()
    else:
        _overrides[service] = clients
