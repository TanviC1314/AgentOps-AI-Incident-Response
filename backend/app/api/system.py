"""Read-only view of how this AgentOps instance is configured. No secrets: only policy and on/off facts."""
from fastapi import APIRouter

from app.config import get_settings
from app.models.enums import ActionType
from app.services import catalog

router = APIRouter(tags=["system"], prefix="/system")


@router.get("/settings")
def settings_summary():
    s = get_settings()
    return {
        "environment": s.environment,
        "safety": {
            "actions_allowed": [a.value for a in ActionType],
            "approval_required_for_risk": sorted(s.approval_risk_levels),
            "min_replicas": s.min_replicas, "max_replicas": s.max_replicas,
            "namespace": s.kubernetes_namespace, "kubernetes_enabled": s.kubernetes_enabled,
        },
        "verification": {
            "max_error_rate": s.verify_max_error_rate, "max_p95_latency_seconds": s.verify_max_p95_latency_seconds,
            "required_consecutive_passes": s.verify_required_consecutive_passes, "timeout_seconds": s.verify_timeout_seconds,
        },
        "agent": {"mode": "llm" if s.llm_enabled else "deterministic", "provider": s.llm_provider if s.llm_enabled else None,
                  "model": s.llm_model if s.llm_enabled else None},
        "simulation_enabled": s.simulation_enabled,
        "monitored_services": [{"name": catalog.default_service(), "kind": "api"}, *({"name": w.name, "kind": "website", "title": w.title} for w in catalog.WEBSITES.values())],
    }
