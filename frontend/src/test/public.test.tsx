import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PublicIncidents from "../pages/PublicIncidents";

const body = (name: string) => ({ incidents: [{ id: name, name, status: "resolved", impact: "major", created_at: "2026-01-01T10:00:00Z", resolved_at: "2026-01-01T10:01:00Z" }] });

afterEach(() => vi.unstubAllGlobals());

describe("Public incidents page", () => {
  it("shows what each source returned and names the ones that failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("docker") ? Promise.reject(new Error("down")) : { ok: true, json: async () => body(url.includes("github") ? "Actions delayed" : "Publish errors") }));
    render(<PublicIncidents />);
    expect(await screen.findByText("Actions delayed")).toBeInTheDocument();
    expect(screen.getByText("Publish errors")).toBeInTheDocument();
    expect(screen.getByText(/Unavailable right now: Docker/)).toBeInTheDocument();
  });

  it("reports an error rather than an empty list when nothing is reachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503 })));
    render(<PublicIncidents />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No public status page could be reached");
  });
});
