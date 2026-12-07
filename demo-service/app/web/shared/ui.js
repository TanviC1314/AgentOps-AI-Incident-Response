// Tiny helpers shared by the demo websites: DOM building, icons, API access, routing and formatting.
export const h = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, value);
  }
  append(node, kids);
  return node;
};
export function append(node, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); // text is never parsed as HTML
  }
  return node;
}
export const clear = (node, ...kids) => { node.replaceChildren(); return append(node, kids); };
/** Builds an element from a trusted, static SVG string. Never pass user data here. */
export const svg = (markup) => { const t = document.createElement("template"); t.innerHTML = markup.trim(); return t.content.firstChild; };

const PATHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 6 6 6-6 6"/>', left: '<path d="m15 6-6 6 6 6"/>', up: '<path d="m6 15 6-6 6 6"/>',
  truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4l2-2"/><path d="M20 20v-5h-5"/>',
  minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 3-5.5 6.5-5.5s6.5 1.9 6.5 5.5"/><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.8c2.2.6 3.5 2.3 3.5 5.2"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.7 16a5 5 0 0 1 6.6 0"/><circle cx="12" cy="19" r="1"/>',
  coffee: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2M7 3v3M11 3v3"/>',
  pool: '<path d="M3 17c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1M3 13c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1"/><path d="M8 11V5a2 2 0 0 1 4 0M14 11V5a2 2 0 0 1 4 0M8 8h6"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3z"/><circle cx="7.5" cy="13.5" r=".8"/><circle cx="16.5" cy="13.5" r=".8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
  send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>', home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>', bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  out: '<path d="M7 17 17 7M9 7h8v8"/>', in: '<path d="M17 7 7 17M15 17H7V9"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4.5M12 17.5h.01"/>', bed: '<path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.6"/>',
  spa: '<path d="M12 21c-5 0-8-3-8-8 5 0 8 3 8 8zM12 21c5 0 8-3 8-8-5 0-8 3-8 8zM12 15c-2-2-2-6 0-10 2 4 2 8 0 10z"/>',
  bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>', gift: '<rect x="3" y="9" width="18" height="11" rx="1"/><path d="M12 9v11M3 13h18M12 9c-3 0-5-1-5-3a2 2 0 0 1 3-1.5c1 .6 2 2.5 2 4.5zM12 9c3 0 5-1 5-3a2 2 0 0 0-3-1.5c-1 .6-2 2.5-2 4.5z"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
};
export const icon = (name, size = 20, extra = "") =>
  svg(`<svg class="icon ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] ?? ""}</svg>`);

export const stars = (rating, size = 14) => {
  const row = (color) => h("span", { style: { display: "flex", color } }, [1, 2, 3, 4, 5].map(() => svg(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS.star.match(/d="([^"]+)"/)[1]}" fill="currentColor"/></svg>`)));
  const front = row("#f5a623");
  Object.assign(front.style, { position: "absolute", inset: "0", overflow: "hidden", width: `${(rating / 5) * 100}%` });
  return h("span", { class: "stars", style: { position: "relative", display: "inline-block", lineHeight: 0 }, role: "img", "aria-label": `${rating} out of 5` }, row("#d9dde2"), front);
};

export const money = (n, currency = "EUR") => new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(n);
export const shortDate = (iso) => new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short" }).format(new Date(iso));
export const longDate = (iso) => new Intl.DateTimeFormat("en-IE", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
export const dateTime = (iso) => new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// ---- API access. Failures carry the HTTP status so each page can explain them in its own words.
export class ApiError extends Error {
  constructor(status, message, path, ms, requestId) { super(message); Object.assign(this, { status, path, ms, requestId }); }
  get offline() { return this.status === 0; }
  get slow() { return this.ms > 5000; }
}
const session = (() => { try { return localStorage.getItem("session") || (localStorage.setItem("session", crypto.randomUUID()), localStorage.getItem("session")); } catch { return "anonymous"; } })();

export async function api(path, { method = "GET", body, params, signal } = {}) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== "" && v != null && v !== false) url.searchParams.set(k, v);
  const started = performance.now();
  let res;
  try {
    res = await fetch(url, { method, signal, headers: { "X-Session": session, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiError(0, "The server could not be reached", path, performance.now() - started);
  }
  const ms = Math.round(performance.now() - started);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map((d) => `${d.loc?.slice(-1)[0] ?? "field"}: ${d.msg}`).join("; ") : data.detail;
    throw new ApiError(res.status, detail || res.statusText, path, ms, res.headers.get("X-Request-ID"));
  }
  data._ms = ms;
  return data;
}

// ---- hash routing: "#/products/3?x=1"
export function router(routes, mount, onChange) {
  let token = 0;
  async function render() {
    const [path, query = ""] = (location.hash.slice(1) || "/").split("?");
    const params = Object.fromEntries(new URLSearchParams(query));
    const mine = ++token;
    for (const [pattern, view] of routes) {
      const m = path.match(new RegExp(`^${pattern}$`));
      if (m) {
        onChange?.(path);
        const out = await view({ args: m.slice(1), params, path, stale: () => mine !== token });
        if (mine === token && out) { clear(mount, out); window.scrollTo(0, 0); }
        return;
      }
    }
    clear(mount, h("div", { class: "empty" }, h("strong", {}, "Page not found"), h("a", { href: "#/", class: "btn" }, "Go to the homepage")));
  }
  addEventListener("hashchange", render);
  render();
  return render;
}
export const go = (hash) => { location.hash = hash; };

export function toast(text, kind = "") {
  let host = document.querySelector(".toast-host");
  if (!host) document.body.append((host = h("div", { class: "toast-host", role: "status", "aria-live": "polite" })));
  const t = h("div", { class: `toast ${kind}` }, text);
  host.append(t);
  setTimeout(() => t.remove(), 3200);
}

/** A failure in context. `retry` is optional. The request id helps support find the log line. */
export function problem({ title, body, error, retry, soft = false }) {
  return h("div", { class: `problem${soft ? " soft" : ""}`, role: "alert" },
    icon("alert", 20),
    h("div", {}, h("h3", {}, title), h("p", {}, body),
      retry && h("button", { class: "btn small", onclick: retry }, icon("refresh", 14), "Try again"),
      error && h("small", {}, `${error.offline ? "No response" : `Error ${error.status}`}${error.requestId ? ` · reference ${error.requestId}` : ""}`)));
}

/** Shows `slowText` if the work takes longer than `after` ms, so a slow service feels slow rather than broken. */
export function whenSlow(target, text, after = 1500) {
  const timer = setTimeout(() => target.append(h("div", { class: "notice", "data-slow": "" }, h("span", { class: "spinner" }), text)), after);
  return () => { clearTimeout(timer); target.querySelectorAll("[data-slow]").forEach((n) => n.remove()); };
}

export async function buildInfo() {
  try { return await api("/api/app"); } catch { return { version: "" }; }
}
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
