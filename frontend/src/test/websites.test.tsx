import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../api/client";
import Websites, { WebsiteDetailPage } from "../pages/Websites";
import { incident, proposal } from "./fixtures";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual<typeof import("../api/client")>("../api/client");
  return { ...actual, get: vi.fn(), post: vi.fn() };
});
const get = vi.mocked(client.get);
const post = vi.mocked(client.post);

const site = (name: string, title: string, extra = {}) => ({
  name, title, description: `${title} description`, url: `http://localhost:8011`, status: "healthy",
  health: { healthy: true, probe: {}, prometheus: {}, kubernetes: { pods_ready: 1, pods_total: 1 } },
  metrics: { error_ratio: 0, p95_latency_seconds: 0.02, request_rate_per_s: 5, db_timeouts_per_s: 0, versions: ["1.0.0"] },
  active_incident: null, recent_incidents: [], investigation: null, recovery: null, pending_proposal_id: null, ...extra,
});
const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="/websites" element={<Websites />} /><Route path="/websites/:name" element={<WebsiteDetailPage />} /></Routes></MemoryRouter>,
);

beforeEach(() => { get.mockReset(); post.mockReset(); localStorage.clear(); });

describe("Demo websites", () => {
  it("lists each website with health and only its own incident", async () => {
    get.mockResolvedValue({ websites: [
      site("shopflow", "ShopFlow", { status: "degraded", active_incident: incident({ service: "shopflow" }), recent_incidents: [incident({ service: "shopflow" })] }),
      site("payflow", "PayFlow"),
    ] });
    renderAt("/websites");
    const shop = await screen.findByTestId("site-shopflow");
    expect(within(shop).getAllByText(/HighErrorRate/).length).toBeGreaterThan(0);
    expect(within(screen.getByTestId("site-payflow")).queryByText(/HighErrorRate/)).not.toBeInTheDocument();
    expect(screen.getByText("degraded")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Needs attention: ShopFlow");
    expect(within(shop).getByText("View incidents")).toHaveAttribute("href", "/incidents?service=shopflow");
  });

  it("says all sites are healthy when none has a problem", async () => {
    get.mockResolvedValue({ websites: [site("shopflow", "ShopFlow"), site("payflow", "PayFlow")] });
    renderAt("/websites");
    expect(await screen.findByText("All demo websites are healthy")).toBeInTheDocument();
  });

  it("injects the failure into the selected website only and claims no detection", async () => {
    get.mockImplementation(async (url: string) => (url.startsWith("/logs") ? { count: 0, entries: [] } : site("payflow", "PayFlow")));
    post.mockResolvedValue({});
    renderAt("/websites/payflow");
    await userEvent.click(within(await screen.findByTestId("scenario-database_timeout")).getByText("Trigger"));
    expect(post).toHaveBeenCalledWith("/simulations/database_timeout?service=payflow", undefined, undefined);
    expect(await screen.findByRole("status")).toHaveTextContent("only when Prometheus actually raises an alert");
    expect(screen.getByText("No incidents")).toBeInTheDocument();
    expect(screen.queryByTestId("proposal-card")).not.toBeInTheDocument();
  });

  it("offers the scenarios this website defines and triggers one for that website", async () => {
    get.mockImplementation(async (url: string) => (url.startsWith("/logs") ? { count: 0, entries: [] }
      : site("shopflow", "ShopFlow", { scenarios: [{ id: "checkout_unavailable", label: "Checkout service unavailable", description: "Checkout returns 503." }] })));
    post.mockResolvedValue({});
    renderAt("/websites/shopflow");
    expect(await screen.findByText("Checkout returns 503.")).toBeInTheDocument();
    expect(screen.queryByText("High API latency")).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId("scenario-checkout_unavailable")).getByText("Trigger"));
    expect(post).toHaveBeenCalledWith("/simulations/checkout_unavailable?service=shopflow", undefined, undefined);
  });

  it("shows the investigation and asks for approval", async () => {
    const i = incident({ service: "shopflow", status: "awaiting_approval" });
    get.mockImplementation(async (url: string) => {
      if (url.startsWith("/logs")) return { count: 1, entries: [{ ts_ns: "1", level: "ERROR", message: "boom in checkout", raw: "" }] };
      if (url.startsWith("/recovery/proposals/")) return proposal();
      return site("shopflow", "ShopFlow", {
        active_incident: i, recent_incidents: [i], pending_proposal_id: proposal().id,
        investigation: { execution_id: "ex1", incident_id: i.id, mode: "deterministic", summary: "ShopFlow returns errors", root_cause: "faulty release", confidence: "high", recommended_action: "rollback_deployment", evidence: [] },
      });
    });
    renderAt("/websites/shopflow");
    expect(await screen.findByText("faulty release")).toBeInTheDocument();
    expect(await screen.findByTestId("proposal-card")).toBeInTheDocument();
    expect(await screen.findByText(/boom in checkout/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
