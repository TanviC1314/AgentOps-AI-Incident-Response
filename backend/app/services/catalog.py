"""The services AgentOps is allowed to observe and act on. Anything not listed here can never be recovered."""
from dataclasses import dataclass, field

from app.config import get_settings


@dataclass(frozen=True)
class Scenario:
    """A failure that can be injected. `fault` is the payload for the service's admin API; `rollout` instead deploys a faulty release."""
    id: str
    label: str
    description: str
    fault: dict | None = None
    rollout: bool = False


# Failures every service supports. Website scenarios below narrow them to one workflow, such as checkout.
GENERIC = {s.id: s for s in (
    Scenario("high_latency", "High latency", "Adds 2s latency to every request on the service -> HighLatency alert", {"type": "latency", "latency_ms": 2000}),
    Scenario("high_error_rate", "High error rate", "Makes 60% of requests fail with HTTP 500 -> HighErrorRate alert", {"type": "errors", "error_rate": 0.6}),
    Scenario("unhealthy_instances", "Unhealthy instance", "Makes the instance fail health/readiness checks -> UnhealthyInstances alert", {"type": "unhealthy"}),
    Scenario("database_timeout", "Database connection timeout", "Database calls time out and requests fail with HTTP 503 -> DatabaseTimeout alert", {"type": "db_timeout"}),
    Scenario("failed_deployment", "Bad deployment", "Rolls out a faulty release (v2.0.0) to the Kubernetes deployment -> HighErrorRate alert", rollout=True),
)}


def _fault(id: str, label: str, description: str, **fault) -> Scenario:
    return Scenario(id, label, description, fault)


def _bad_release(description: str) -> Scenario:
    return Scenario("failed_deployment", "Bad deployment", description, rollout=True)


@dataclass(frozen=True)
class Website:
    name: str  # service label in metrics/logs/alerts AND the Kubernetes deployment name
    title: str
    description: str
    port: int  # host port published by the kind cluster (see kind/kind-config.yaml)
    scenarios: tuple[Scenario, ...] = field(default=())


WEBSITES: dict[str, Website] = {w.name: w for w in (
    Website("shopflow", "ShopFlow", "Online store with product listings, cart and checkout.", 8011, (
        _fault("product_api_500", "Product API returns HTTP 500", "Browsing and product pages fail with HTTP 500.", type="errors", error_rate=1.0, scope="catalog", status_code=500,
               message="Product catalogue query failed: upstream catalog-db returned an invalid response"),
        _fault("checkout_unavailable", "Checkout service unavailable", "Placing an order fails with HTTP 503; browsing keeps working.", type="errors", error_rate=1.0, scope="checkout",
               status_code=503, message="Checkout service unavailable: connection to order-service refused"),
        _fault("search_slow", "Product search slow", "Search takes about 2.5 seconds per request.", type="latency", latency_ms=2500, scope="search"),
        _fault("inventory_mismatch", "Inventory shows wrong availability", "Items appear out of stock and checkout fails on a stock conflict.", type="inventory"),
        _fault("server_unhealthy", "Application server unhealthy", "The instance fails its readiness checks and leaves the load balancer.", type="unhealthy"),
        _bad_release("Rolls out a faulty release (v2.0.0): many requests fail with HTTP 500."),
    )),
    Website("payflow", "PayFlow", "Payments app with transaction history and payment processing.", 8012, (
        _fault("payment_500", "Payment processing returns HTTP 500", "Submitting a payment fails with HTTP 500.", type="errors", error_rate=1.0, scope="payment", status_code=500,
               message="Payment processor returned HTTP 500 while authorising the transaction"),
        _fault("payment_latency", "Payment API high latency", "Payments take about 2.5 seconds to process.", type="latency", latency_ms=2500, scope="payment"),
        GENERIC["database_timeout"],
        _fault("transactions_unhealthy", "Transaction service unhealthy", "The instance fails its readiness checks.", type="unhealthy"),
        _fault("payment_failures", "Payment requests fail repeatedly", "Most requests fail with HTTP 500.", type="errors", error_rate=0.6, scope="all", status_code=500),
        _bad_release("Rolls out a faulty release (v2.0.0): many requests fail with HTTP 500."),
    )),
    Website("bookease", "BookEase", "Booking site with availability, reservations and booking management.", 8013, (
        _fault("availability_500", "Availability API returns HTTP 500", "Searching dates and rooms fails with HTTP 500.", type="errors", error_rate=1.0, scope="availability",
               status_code=500, message="Availability lookup failed: inventory-service returned HTTP 500"),
        _fault("booking_slow", "Booking API slow", "Reservations take about 2.5 seconds.", type="latency", latency_ms=2500, scope="reservation"),
        _fault("reservation_unavailable", "Reservation service unavailable", "Reserving a room fails with HTTP 503.", type="errors", error_rate=1.0, scope="reservation",
               status_code=503, message="Reservation service unavailable: could not reach booking-engine"),
        GENERIC["database_timeout"],
        _fault("booking_unhealthy", "Booking instance unhealthy", "The instance fails its readiness checks.", type="unhealthy"),
        _bad_release("Rolls out a faulty release (v2.0.0): many requests fail with HTTP 500."),
    )),
)}


def default_service() -> str:
    return get_settings().demo_service_name


def scenario_for(service: str, scenario_id: str) -> Scenario | None:
    site = WEBSITES.get(service)
    own = next((s for s in site.scenarios if s.id == scenario_id), None) if site else None
    return own or GENERIC.get(scenario_id)


def is_managed(service: str) -> bool:
    return service == default_service() or service in WEBSITES


def internal_url(service: str) -> str | None:
    """Where the backend reaches the service."""
    settings = get_settings()
    if service == default_service():
        return settings.demo_service_url
    site = WEBSITES.get(service)
    return f"http://{settings.demo_apps_host}:{site.port}" if site else None


def public_url(service: str) -> str | None:
    """Where a person's browser reaches the website."""
    site = WEBSITES.get(service)
    return f"http://{get_settings().demo_apps_public_host}:{site.port}" if site else None


def deployment_for(service: str) -> str:
    return get_settings().kubernetes_deployment if service == default_service() else service
