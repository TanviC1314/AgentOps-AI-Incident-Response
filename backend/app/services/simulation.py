"""Failure simulation controller.

Scenarios genuinely change the behaviour of the demo workload; nothing here creates incidents or
alerts. Detection must come from Prometheus rules -> Alertmanager -> the AgentOps webhook.
"""
from app.config import get_settings
from app.core.errors import ConflictError, ValidationFailed
from app.integrations.http import IntegrationError
from app.integrations.registry import get_clients
from app.services import catalog

SCENARIOS = {sid: sc.description for sid, sc in catalog.GENERIC.items()}  # generic failures; websites add their own


def _image_repo(image: str) -> str:
    return image.rsplit(":", 1)[0] if ":" in image.rsplit("/", 1)[-1] else image


def _require_managed(service: str) -> None:
    if not catalog.is_managed(service):
        raise ValidationFailed(f"Unknown service '{service}'", {"allowed": [catalog.default_service(), *catalog.WEBSITES]})


def trigger(scenario: str, service: str | None = None) -> dict:
    settings = get_settings()
    service = service or catalog.default_service()
    if not settings.simulation_enabled:
        raise ConflictError("Failure simulation is disabled (SIMULATION_ENABLED=false)")
    _require_managed(service)
    spec = catalog.scenario_for(service, scenario)
    if spec is None:
        site = catalog.WEBSITES.get(service)
        raise ValidationFailed(f"Unknown scenario '{scenario}'", {"allowed": sorted({*SCENARIOS, *(s.id for s in site.scenarios)} if site else SCENARIOS)})
    c = get_clients(service)
    if spec.fault is not None:
        applied = c.demo.inject_fault(dict(spec.fault))
    else:
        dep = c.cluster.get_deployment()  # raises IntegrationError if Kubernetes is unavailable
        if dep["version"] == settings.demo_bad_version:
            raise ConflictError(f"Version {settings.demo_bad_version} is already deployed")
        image = f"{_image_repo(dep['image'])}:{settings.demo_bad_version}"
        applied = c.cluster.apply_release(
            image, {"APP_VERSION": settings.demo_bad_version, "BAD_RELEASE": "true"},
            f"simulated faulty release {settings.demo_bad_version}",
        )
    return {"scenario": scenario, "service": service, "description": spec.description, "applied": applied}


def reset(service: str | None = None) -> dict:
    """Restore normal behaviour: clear injected faults and go back to the baseline release if needed."""
    settings = get_settings()
    service = service or catalog.default_service()
    _require_managed(service)
    c = get_clients(service)
    result: dict = {"service": service}
    try:
        dep = c.cluster.get_deployment()
        if dep["version"] != settings.demo_baseline_version:
            # Prefer a real rollback: a fresh apply would look like a new release whose predecessor is the bad one.
            earlier = next((h for h in c.cluster.rollout_history() if h["version"] == settings.demo_baseline_version), None)
            if earlier:
                c.cluster.rollback(earlier["revision"])
            else:
                c.cluster.apply_release(
                    f"{_image_repo(dep['image'])}:{settings.demo_baseline_version}",
                    {"APP_VERSION": settings.demo_baseline_version, "BAD_RELEASE": "false"}, "simulation reset to baseline release",
                )
            result["redeployed_baseline"] = c.cluster.wait_for_rollout(settings.rollout_timeout_seconds).get("rollout_complete")
    except IntegrationError as exc:
        result["kubernetes"] = exc.as_dict()
    try:
        result["demo_service"] = c.demo.reset()
    except IntegrationError:
        # An unready pod is taken out of its Service, so its admin API is unreachable. Faults live in memory:
        # restarting the pod clears them. Without a cluster this raises and the reset is reported as failed.
        result["restarted_pods"] = c.cluster.restart_pods("all")
    return result


def status() -> dict:
    c = get_clients()
    out: dict = {"scenarios": SCENARIOS, "enabled": get_settings().simulation_enabled}
    try:
        out["demo_service"] = c.demo.admin_state()
    except IntegrationError as exc:
        out["demo_service"] = {"error": exc.as_dict()}
    return out
