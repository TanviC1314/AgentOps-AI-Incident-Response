"""Prometheus HTTP API client. All operational metrics come from here, never from the LLM."""
import re

from app.integrations.http import IntegrationError, JsonClient

_SAFE = re.compile(r"^[A-Za-z0-9_.\-]+$")


def error_rate_query(window: str, version_selector: str = "") -> str:
    """5xx per second. A pod that never returned a 5xx has no error series, so fall back to 0 x traffic:
    zero when requests are being served, still "no data" when they are not."""
    req = f'demo_http_requests_total{{path=~"/api/.*"{version_selector}}}'
    err = f'demo_http_requests_total{{status=~"5..",path=~"/api/.*"{version_selector}}}'
    return f"(sum(rate({err}[{window}])) or sum(rate({req}[{window}])) * 0)"


def error_ratio_query(window: str, version_selector: str = "") -> str:
    req = f'demo_http_requests_total{{path=~"/api/.*"{version_selector}}}'
    return f"{error_rate_query(window, version_selector)} / sum(rate({req}[{window}]))"


class PrometheusClient(JsonClient):
    source = "prometheus"

    def query(self, promql: str) -> list[dict]:
        body = self.get_json("/api/v1/query", params={"query": promql})
        if body.get("status") != "success":
            raise IntegrationError(self.source, f"query failed: {body.get('error')}", "bad_response")
        return body["data"]["result"]

    def scalar(self, promql: str) -> float | None:
        """First sample value, or None if the series is absent/NaN (i.e. no data - never assumed 0)."""
        result = self.query(promql)
        if not result:
            return None
        value = float(result[0]["value"][1])
        return None if value != value else value  # NaN -> None

    def firing_alerts(self) -> list[dict]:
        body = self.get_json("/api/v1/alerts")
        return [a for a in body["data"]["alerts"] if a.get("state") == "firing"]

    def service_metrics(self, window: str = "1m", version: str | None = None, service: str = "demo-service") -> dict:
        if not _SAFE.match(service):
            raise IntegrationError(self.source, "invalid service name", "invalid_input")
        svc = f',service="{service}"'
        only = f'{{service="{service}"}}'
        vsel = svc + (f',version="{version}"' if version else "")
        req = f'demo_http_requests_total{{path=~"/api/.*"{vsel}}}'
        p95_sel = f'demo_http_request_duration_seconds_bucket{{path=~"/api/.*"{svc}}}'
        queries = {
            "request_rate_per_s": f"sum(rate({req}[{window}]))",
            "error_rate_per_s": error_rate_query(window, vsel),
            "error_ratio": error_ratio_query(window, vsel),
            "p95_latency_seconds": f"histogram_quantile(0.95, sum(rate({p95_sel}[{window}])) by (le))",
            "db_timeouts_per_s": f"sum(rate(demo_db_timeouts_total{only}[{window}]))",
            "active_requests": f"sum(demo_http_active_requests{only})",
            "healthy_instances": f"sum(demo_service_healthy{only})",
            "unhealthy_instances": f"count(demo_service_healthy{only} == 0) or vector(0)",
            "up": f'min(up{{job="demo-service"{svc}}})',
            "memory_bytes": f'sum(process_resident_memory_bytes{{job="demo-service"{svc}}})',
            "cpu_cores": f'sum(rate(process_cpu_seconds_total{{job="demo-service"{svc}}}[{window}]))',
        }
        out: dict = {"window": window, "source": "prometheus"}
        for key, q in queries.items():
            out[key] = self.scalar(q)  # IntegrationError propagates -> structured tool error
        versions = self.query(f"demo_service_build_info{only} == 1")
        out["versions"] = sorted({r["metric"].get("version", "") for r in versions})
        return out
