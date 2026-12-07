"""Demo websites: live status from the real telemetry sources plus their incidents from the database."""
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.db import get_session
from app.integrations.http import IntegrationError
from app.models import AgentExecution, Incident, RecoveryAction, RecoveryProposal
from app.repositories.incidents import TERMINAL
from app.services import catalog, telemetry

router = APIRouter(tags=["websites"], prefix="/websites")


def _live(name: str) -> dict:
    health = telemetry.service_health(name)
    try:
        metrics = telemetry.service_metrics("1m", service=name)
    except IntegrationError as exc:
        metrics = {"error": exc.as_dict()}
    # "unknown" when nothing can be observed, rather than claiming the site is down or fine.
    if health["probe"].get("ready", {}).get("status_code") is None and health["prometheus"].get("up") in (None, 0, 0.0):
        status = "unreachable"
    elif not health["healthy"] or (metrics.get("error_ratio") or 0) > 0.2 or (metrics.get("p95_latency_seconds") or 0) > 1:
        status = "degraded"
    else:
        status = "healthy"
    return {"status": status, "health": health, "metrics": metrics}


def _incident(i: Incident) -> dict:
    return {"id": i.id, "title": i.title, "service": i.service, "severity": i.severity, "status": i.status,
            "created_at": i.created_at, "resolved_at": i.resolved_at, "resolution": i.resolution}


def _summary(db: Session, site: catalog.Website, live: dict) -> dict:
    incidents = db.scalars(select(Incident).where(Incident.service == site.name).order_by(Incident.created_at.desc()).limit(10)).all()
    active = next((i for i in incidents if i.status not in TERMINAL), None)
    return {
        "name": site.name, "title": site.title, "description": site.description, "url": catalog.public_url(site.name), **live,
        "scenarios": [{"id": s.id, "label": s.label, "description": s.description} for s in site.scenarios],
        "active_incident": _incident(active) if active else None,
        "recent_incidents": [_incident(i) for i in incidents],
    }


@router.get("")
def list_websites(db: Session = Depends(get_session)):
    names = list(catalog.WEBSITES)
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        live = dict(zip(names, pool.map(_live, names)))
    return {"websites": [_summary(db, catalog.WEBSITES[n], live[n]) for n in names]}


@router.get("/{name}")
def website(name: str, db: Session = Depends(get_session)):
    site = catalog.WEBSITES.get(name)
    if site is None:
        raise NotFoundError(f"Unknown website '{name}'")
    out = _summary(db, site, _live(name))
    latest = out["recent_incidents"][0] if out["recent_incidents"] else None
    out["investigation"] = out["recovery"] = None
    if latest:
        execution = db.scalars(select(AgentExecution).where(AgentExecution.incident_id == latest["id"])
                               .order_by(AgentExecution.started_at.desc())).first()
        if execution and execution.diagnosis:
            d = execution.diagnosis
            out["investigation"] = {
                "execution_id": execution.id, "incident_id": latest["id"], "mode": execution.mode,
                "summary": d.get("incident_summary"), "root_cause": d.get("root_cause", {}).get("description"),
                "confidence": d.get("confidence"), "recommended_action": d.get("recommended_action", {}).get("action_type"),
                "evidence": [{"id": e["id"], "source": e["source"], "summary": e["summary"]} for e in d.get("evidence", [])],
            }
        action = db.scalars(select(RecoveryAction).where(RecoveryAction.incident_id == latest["id"])
                            .order_by(RecoveryAction.started_at.desc())).first()
        if action:
            out["recovery"] = {"incident_id": latest["id"], "action_type": action.action_type, "status": action.status,
                               "verification": action.verification, "error": action.error}
    out["pending_proposal_id"] = db.scalars(
        select(RecoveryProposal.id).join(Incident, Incident.id == RecoveryProposal.incident_id)
        .where(Incident.service == name, RecoveryProposal.status == "pending_approval")
        .order_by(RecoveryProposal.created_at.desc())).first()
    return out
