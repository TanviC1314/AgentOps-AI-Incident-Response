import { AxiosError, type AxiosAdapter, type AxiosResponse } from "axios";

export interface Recording { recorded_at: string; responses: Record<string, unknown> }

type Item = Record<string, unknown>;
const FILTERS = ["status", "severity", "incident_id", "action", "service"];

/** Serves recorded responses, applying the same filtering and paging the list endpoints offer. Never mutates. */
export function demoAdapter(load: () => Promise<Recording>): AxiosAdapter {
  return async (config) => {
    const reply = (status: number, data: unknown): AxiosResponse => ({ data, status, statusText: String(status), headers: {}, config });
    const fail = (status: number, message: string): never => {
      throw new AxiosError(message, "ERR_BAD_REQUEST", config, null, reply(status, { error: { message } }));
    };
    if ((config.method ?? "get").toLowerCase() !== "get") {
      fail(403, "Actions are disabled on this hosted view.");
    }
    const params = (config.params ?? {}) as Record<string, unknown>;
    const { responses } = await load();
    // Endpoints that take `service` without being lists (health, metrics, pods...) are recorded once per service.
    const scoped = typeof params.service === "string" ? responses[`${config.url}?service=${params.service}`] : undefined;
    const recorded = scoped ?? responses[config.url ?? ""];
    if (recorded === undefined) fail(404, "Not part of the recorded demo");

    const page = recorded as { items?: Item[] };
    if (!Array.isArray(page.items)) return reply(200, recorded);
    const items = page.items.filter((item) => FILTERS.every((f) => !params[f] || item[f] === params[f]));
    const size = Number(params.page_size ?? 20);
    const number = Number(params.page ?? 1);
    return reply(200, { items: items.slice((number - 1) * size, number * size), total: items.length, page: number, page_size: size });
  };
}
