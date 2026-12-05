import axios from "axios";
import { describe, expect, it } from "vitest";
import { demoAdapter } from "../api/demo";

const recording = {
  recorded_at: "2026-01-01T00:00:00Z",
  responses: { "/incidents": { items: [{ id: "a", status: "resolved" }, { id: "b", status: "open" }] } },
};
const api = axios.create({ adapter: demoAdapter(async () => recording) });

describe("demo adapter", () => {
  it("filters and pages the recorded list", async () => {
    const { data } = await api.get("/incidents", { params: { status: "open", page_size: 1 } });
    expect(data).toMatchObject({ total: 1, items: [{ id: "b" }] });
  });

  it("refuses to change anything", async () => {
    await expect(api.post("/incidents")).rejects.toMatchObject({ response: { status: 403 } });
  });

  it("does not invent data for unrecorded paths", async () => {
    await expect(api.get("/nope")).rejects.toMatchObject({ response: { status: 404 } });
  });
});
