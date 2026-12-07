"""Monitored demo workload. SERVICE_NAME picks the app: the order API (demo-service) or one of the demo websites.

It produces *real* Prometheus metrics and structured JSON logs. Failure scenarios genuinely change
its behaviour (latency, 5xx responses, readiness) so that Prometheus rules fire for real.
"""
import asyncio
import json
import logging
import os
import random
import sys
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest
from pydantic import BaseModel, Field

from app.sites import SITES
from app.sites.common import SiteContext, hit

SERVICE = os.getenv("SERVICE_NAME", "demo-service")
WEB = Path(__file__).with_name("web")
DB_TIMEOUT_SECONDS = float(os.getenv("DB_TIMEOUT_SECONDS", "2.5"))
VERSION = os.getenv("APP_VERSION", "1.0.0")
BAD_RELEASE = os.getenv("BAD_RELEASE", "false").lower() == "true"  # simulates a faulty deployment
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "local-admin-token")
SELF_TRAFFIC_RPS = float(os.getenv("SELF_TRAFFIC_RPS", "5"))
BAD_RELEASE_ERROR_RATE = 0.6

# ---------------------------------------------------------------- logging
from contextvars import ContextVar  # noqa: E402

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
incident_id_var: ContextVar[str | None] = ContextVar("incident_id", default=None)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
            "service": SERVICE,
            "level": record.levelname,
            "request_id": request_id_var.get(),
            "incident_id": incident_id_var.get(),
            "version": VERSION,
            "message": record.getMessage(),
        }
        for k in ("path", "status", "duration_ms", "error"):
            if hasattr(record, k):
                payload[k] = getattr(record, k)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


handler = logging.StreamHandler(sys.stdout)
handler.setFormatter(JsonFormatter())
logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
logging.getLogger("uvicorn.access").disabled = True
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger(SERVICE)

# ---------------------------------------------------------------- metrics
REQUESTS = Counter("demo_http_requests_total", "HTTP requests", ["method", "path", "status", "version"])
ERRORS = Counter("demo_http_request_errors_total", "HTTP 5xx responses", ["path", "version"])
LATENCY = Histogram(
    "demo_http_request_duration_seconds", "HTTP request latency", ["path"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)
ACTIVE = Gauge("demo_http_active_requests", "In-flight requests")
HEALTHY = Gauge("demo_service_healthy", "1 when the instance reports healthy")
BUILD = Gauge("demo_service_build_info", "Deployment version", ["version"])
FAULT = Gauge("demo_fault_active", "Simulated fault currently active", ["type"])
DB_TIMEOUTS = Counter("demo_db_timeouts_total", "Database connection timeouts", ["version"])
BUILD.labels(VERSION).set(1)
DB_TIMEOUTS.labels(VERSION)  # export 0 from the start so rate() has a baseline


# ---------------------------------------------------------------- fault state
class FaultState:
    def __init__(self):
        self.reset()

    def reset(self):
        self.latency_ms = 0
        self.error_rate = 0.0
        self.unhealthy = False
        self.db_timeout = False
        # Where each fault applies: "all" or one workflow of a website (for example "checkout").
        self.latency_scope = self.error_scope = self.db_scope = "all"
        self.error_status = 500
        self.error_message = ""
        self.inventory_drift = False  # ShopFlow only: the inventory service reports wrong availability
        self.update_gauges()

    def error_rate_for(self, scope: str) -> float:
        injected = self.error_rate if self.error_scope in ("all", scope) else 0.0
        return max(injected, BAD_RELEASE_ERROR_RATE if BAD_RELEASE else 0.0)

    def update_gauges(self):
        HEALTHY.set(0 if self.unhealthy else 1)
        FAULT.labels("latency").set(1 if self.latency_ms else 0)
        FAULT.labels("errors").set(1 if self.error_rate else 0)
        FAULT.labels("unhealthy").set(1 if self.unhealthy else 0)
        FAULT.labels("bad_release").set(1 if BAD_RELEASE else 0)
        FAULT.labels("db_timeout").set(1 if self.db_timeout else 0)
        FAULT.labels("inventory").set(1 if self.inventory_drift else 0)

    def as_dict(self) -> dict:
        return {
            "version": VERSION, "latency_ms": self.latency_ms, "error_rate": self.error_rate,
            "unhealthy": self.unhealthy, "db_timeout": self.db_timeout, "bad_release": BAD_RELEASE,
            "scopes": {"latency": self.latency_scope, "errors": self.error_scope, "db_timeout": self.db_scope}, "inventory_drift": self.inventory_drift,
        }


faults = FaultState()
ORDERS = {i: {"id": i, "customer": f"customer-{i % 7}", "total": round(10 + i * 1.5, 2), "status": "paid"} for i in range(1, 51)}


# ---------------------------------------------------------------- app
async def _self_traffic(app: FastAPI):
    """Steady synthetic traffic through the real HTTP stack so metrics always have data."""
    if SELF_TRAFFIC_RPS <= 0:
        return
    steps = SITES[SERVICE].journey if SERVICE in SITES else None
    weights = [w for w, _ in steps] if steps else []
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://self") as client:
        while True:
            try:
                if steps:
                    await random.choices(steps, weights)[0][1](client)
                else:
                    path = "/api/orders" if random.random() < 0.3 else f"/api/orders/{random.randint(1, 60)}"
                    await client.get(path, headers={"X-Request-ID": f"synthetic-{uuid.uuid4().hex[:8]}"})
            except Exception:
                pass
            await asyncio.sleep(1.0 / SELF_TRAFFIC_RPS)


async def _health_logger():
    while True:
        await asyncio.sleep(5)
        if faults.unhealthy:
            log.error("Readiness check failing: database connection pool exhausted", extra={"error": "pool_exhausted"})


@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("service starting", extra={"bad_release": BAD_RELEASE})
    faults.update_gauges()
    tasks = [asyncio.create_task(_self_traffic(app)), asyncio.create_task(_health_logger())]
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title=SERVICE, version=VERSION, lifespan=lifespan)


@app.middleware("http")
async def observe(request: Request, call_next):
    if request.url.path in ("/metrics", "/live"):
        return await call_next(request)
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
    t1 = request_id_var.set(rid)
    t2 = incident_id_var.set(request.headers.get("x-incident-id"))
    ACTIVE.inc()
    start = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["X-Request-ID"] = rid
        return response
    finally:
        elapsed = time.perf_counter() - start
        ACTIVE.dec()
        route_path = getattr(request.scope.get("route"), "path", "unmatched")
        REQUESTS.labels(request.method, route_path, str(status), VERSION).inc()
        LATENCY.labels(route_path).observe(elapsed)
        if status >= 500:
            ERRORS.labels(route_path, VERSION).inc()
        if not route_path.startswith("/admin") and route_path not in ("/health", "/ready"):
            level = logging.ERROR if status >= 500 else (logging.WARNING if elapsed > 1 else logging.INFO)
            log.log(level, f"{request.method} {request.url.path} -> {status}",
                    extra={"path": route_path, "status": status, "duration_ms": round(elapsed * 1000, 1)})
        request_id_var.reset(t1)
        incident_id_var.reset(t2)


async def _apply_faults(what: str, scope: str = "all"):
    """Applies the active faults to one workflow. A fault scoped to "checkout" leaves browsing alone."""
    if faults.latency_ms and faults.latency_scope in ("all", scope):
        await asyncio.sleep(faults.latency_ms / 1000)
    if faults.db_timeout and faults.db_scope in ("all", scope):
        await asyncio.sleep(DB_TIMEOUT_SECONDS)
        DB_TIMEOUTS.labels(VERSION).inc()
        log.error(f"Database connection timeout after {DB_TIMEOUT_SECONDS}s while loading {what}", extra={"error": "db_timeout"})
        raise HTTPException(status_code=503, detail="database connection timeout")
    if random.random() < faults.error_rate_for(scope):
        if faults.error_rate and faults.error_scope in ("all", scope):
            message = faults.error_message or f"Upstream payment-gateway returned 502 while loading {what}"
            log.error(message, extra={"error": "upstream_error"})
            raise HTTPException(status_code=faults.error_status, detail="service unavailable" if faults.error_status == 503 else "internal error")
        if BAD_RELEASE:
            msg = f"Unhandled KeyError 'discount_code' while handling {what} (regression in release {VERSION})"
            try:
                {}["discount_code"]  # a genuine exception, so the traceback is real
            except KeyError:
                log.exception(msg, extra={"error": "KeyError"})
        raise HTTPException(status_code=500, detail="internal error")


@app.get("/")
def index():
    page = WEB / SERVICE / "index.html"
    return FileResponse(page, headers={"Cache-Control": "no-cache"}) if page.is_file() else JSONResponse({"service": SERVICE, "version": VERSION})


@app.get("/api/app")
def app_info():
    return {"name": SERVICE, "title": SITES[SERVICE].title if SERVICE in SITES else SERVICE, "version": VERSION}


def _is_synthetic(request: Request) -> bool:
    return request.headers.get("x-request-id", "").startswith("synthetic-")


class RevalidatedFiles(StaticFiles):
    """Static assets are revalidated on every load (ETag makes that cheap), so a new release shows up immediately."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


if SERVICE in SITES:
    app.include_router(SITES[SERVICE].build(SiteContext(apply=_apply_faults, faults=faults, synthetic=_is_synthetic)))
    app.mount("/site", RevalidatedFiles(directory=WEB / SERVICE), name="site")
    app.mount("/shared", RevalidatedFiles(directory=WEB / "shared"), name="shared")


@app.get("/api/orders")
async def list_orders(limit: int = 20):
    await _apply_faults("order list")
    return {"items": list(ORDERS.values())[: max(1, min(limit, 100))], "version": VERSION}


@app.get("/api/orders/{order_id}")
async def get_order(order_id: int):
    await _apply_faults(f"order {order_id}")
    order = ORDERS.get(order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="order not found")
    return order


@app.get("/health")
def health():
    if faults.unhealthy:
        return JSONResponse(status_code=503, content={"status": "unhealthy", "version": VERSION})
    return {"status": "ok", "version": VERSION}


@app.get("/ready")
def ready():
    if faults.unhealthy:
        return JSONResponse(status_code=503, content={"status": "not_ready", "version": VERSION})
    return {"status": "ready", "version": VERSION}


@app.get("/live")
def live():
    """Liveness is independent of simulated faults so kubelet never self-heals a scenario."""
    return {"status": "alive"}


@app.get("/metrics")
def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


# ---------------------------------------------------------------- admin (failure simulation)
def require_admin(x_admin_token: str | None = Header(default=None)):
    if x_admin_token != ADMIN_TOKEN:
        raise HTTPException(status_code=401, detail="invalid admin token")


class FaultRequest(BaseModel):
    type: str = Field(pattern="^(latency|errors|unhealthy|db_timeout|inventory)$")
    latency_ms: int = Field(default=2000, ge=0, le=10000)
    error_rate: float = Field(default=0.5, ge=0, le=1)
    scope: str = Field(default="all", pattern="^[a-z_]{1,24}$")
    status_code: int = Field(default=500, ge=500, le=503)
    message: str = Field(default="", max_length=200)


@app.get("/admin/state", dependencies=[Depends(require_admin)])
def admin_state():
    return faults.as_dict()


@app.post("/admin/faults", dependencies=[Depends(require_admin)])
def admin_set_fault(req: FaultRequest):
    if req.type == "latency":
        faults.latency_ms, faults.latency_scope = req.latency_ms, req.scope
    elif req.type == "errors":
        faults.error_rate, faults.error_scope = req.error_rate, req.scope
        faults.error_status, faults.error_message = req.status_code, req.message
    elif req.type == "db_timeout":
        faults.db_timeout, faults.db_scope = True, req.scope
    elif req.type == "inventory":
        faults.inventory_drift = True
        faults.error_rate, faults.error_scope, faults.error_status = 1.0, "checkout", 500
        faults.error_message = req.message or "Inventory service returned conflicting stock levels while reserving items"
    else:
        faults.unhealthy = True
    faults.update_gauges()
    log.warning("fault injected", extra={"error": req.type})
    return faults.as_dict()


@app.post("/admin/reset", dependencies=[Depends(require_admin)])
def admin_reset():
    faults.reset()
    log.info("faults reset")
    return faults.as_dict()
