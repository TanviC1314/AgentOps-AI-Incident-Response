import axios from "axios";
import { describe, expect, it } from "vitest";
import { demoAdapter } from "../api/demo";

const recording = {
  recorded_at: "2026-01-01T00:00:00Z",
  responses: {
    "/incidents": { items: [{ id: "a", status: "resolved", service: "shopflow" }, { id: "b", status: "open", service: "payflow" }] },
    "/service/health": { healthy: true, site: "default" },
    "/service/health?service=payflow": { healthy: false, site: "payflow" },
  },
};
const api = axios.create({ adapter: demoAdapter(async () => recording) });

describe("demo adapter", () => {
  it("filters and pages the recorded list", async () => {
    const { data } = await api.get("/incidents", { params: { status: "open", page_size: 1 } });
    expect(data).toMatchObject({ total: 1, items: [{ id: "b" }] });
  });

  it("filters a recorded list by service", async () => {
    const { data } = await api.get("/incidents", { params: { service: "shopflow" } });
    expect(data).toMatchObject({ total: 1, items: [{ id: "a" }] });
  });

  it("serves the response recorded for a service, and the default one otherwise", async () => {
    expect((await api.get("/service/health", { params: { service: "payflow" } })).data).toMatchObject({ site: "payflow" });
    expect((await api.get("/service/health")).data).toMatchObject({ site: "default" });
    expect((await api.get("/service/health", { params: { service: "bookease" } })).data).toMatchObject({ site: "default" });
  });

  it("refuses to change anything", async () => {
    await expect(api.post("/incidents")).rejects.toMatchObject({ response: { status: 403 } });
  });

  it("does not invent data for unrecorded paths", async () => {
    await expect(api.get("/nope")).rejects.toMatchObject({ response: { status: 404 } });
  });
});
