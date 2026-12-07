import { api, buildInfo, clear, dateTime, debounce, go, h, icon, money, problem, router, shortDate, toast, whenSlow } from "/shared/ui.js";
import { logo } from "/shared/art.js";

const view = h("div", { class: "content", id: "view" });
const NAV = [["#/", "Overview", "dashboard", "/"], ["#/transactions", "Transactions", "list", "/transactions"], ["#/pay", "Send payment", "send", "/pay"]];
const side = h("aside", { class: "side", "aria-label": "Main navigation" });
const scrim = h("div", { class: "scrim", onclick: () => toggleMenu(false) });
const version = h("small", {});
const toggleMenu = (open) => { side.classList.toggle("open", open); scrim.classList.toggle("open", open); };

function paintNav(path) {
  clear(side,
    h("div", { class: "brand" }, h("a", { href: "#/", "aria-label": "PayFlow home" }, logo.payflow())),
    NAV.map(([href, text, ic, match]) => h("a", { class: `item${path === match || (match !== "/" && path.startsWith(match)) ? " on" : ""}`, href, onclick: () => toggleMenu(false) }, icon(ic, 18), text)),
    h("div", { class: "grow" }),
    h("div", { class: "acct" }, h("div", { class: "avatar" }, "NW"), h("div", {}, h("b", {}, "Northwind Ltd"), version)));
}

document.getElementById("app").append(h("div", { class: "shell" }, side, h("div", { class: "main" },
  h("div", { class: "bar" }, h("a", { href: "#/" }, logo.payflow()), h("button", { "aria-label": "Open menu", onclick: () => toggleMenu(true) }, icon("menu", 24))), view)), scrim);
buildInfo().then((i) => { version.textContent = i.version ? `Build ${i.version}` : "Business account"; });

// ---------------------------------------------------------------- helpers
const signed = (t) => `${t.amount > 0 ? "+" : "−"}${money(Math.abs(t.amount))}`;
const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const statusBadge = (s) => h("span", { class: `badge ${s}` }, s[0].toUpperCase() + s.slice(1));
const skeletonRows = (n = 6) => h("div", { class: "skel-rows", "aria-busy": "true" }, Array.from({ length: n }, () => h("div", { class: "skeleton" })));
const head = (title, sub, ...actions) => h("div", { class: "head" }, h("div", {}, h("h1", {}, title), sub && h("p", {}, sub)), h("div", { style: { display: "flex", gap: "8px" } }, actions));

function txnTable(items, { compact = false } = {}) {
  if (!items.length) return h("div", { class: "empty" }, h("strong", {}, "No transactions found"), "Try a different search or filter.");
  return h("table", { class: "data" },
    h("thead", {}, h("tr", {}, h("th", {}, "Payee"), !compact && h("th", {}, "Category"), h("th", {}, "Date"), h("th", {}, "Status"), h("th", { class: "right" }, "Amount"))),
    h("tbody", {}, items.map((t) => h("tr", { class: "link", tabindex: 0, onclick: () => go(`/transactions/${t.id}`), onkeydown: (e) => e.key === "Enter" && go(`/transactions/${t.id}`) },
      h("td", {}, h("div", { class: "who" }, h("div", { class: "logo" }, initials(t.payee)), h("div", {}, h("b", {}, t.payee), h("small", {}, t.id)))),
      !compact && h("td", {}, t.category), h("td", {}, dateTime(t.created_at)), h("td", {}, statusBadge(t.status)),
      h("td", { class: "right num" }, h("span", { class: `amt ${t.amount > 0 ? "in" : "out"}` }, signed(t)))))));
}

// ---------------------------------------------------------------- overview
function overview() {
  const top = h("div", { class: "top-grid" }, ...[1, 2, 3].map(() => h("div", { class: "panel skeleton", style: { height: "128px" } })));
  const mid = h("div", { class: "mid-grid" }, h("div", { class: "panel skeleton", style: { height: "250px" } }), h("div", { class: "panel skeleton", style: { height: "250px" } }));
  const recent = h("div", { class: "panel scroll" }, h("header", {}, h("h2", {}, "Recent transactions"), h("a", { class: "btn small", href: "#/transactions" }, "View all")), skeletonRows(5));

  const loadSummary = async () => {
    try {
      const s = await api("/api/summary");
      clear(top,
        h("div", { class: "panel balance" }, h("div", { class: "label" }, "Available balance"), h("div", { class: "amount num" }, money(s.balance)),
          h("div", { class: "row" }, h("a", { class: "btn primary", href: "#/pay" }, icon("send", 16), "Send payment"), h("a", { class: "btn", href: "#/transactions" }, "Transactions"))),
        h("div", { class: "panel stat in" }, h("div", { class: "label" }, icon("in", 16), "Money in · 30 days"), h("div", { class: "value num" }, money(s.income_30d)), h("div", { class: "sub" }, `${s.pending} pending`)),
        h("div", { class: "panel stat out" }, h("div", { class: "label" }, icon("out", 16), "Money out · 30 days"), h("div", { class: "value num" }, money(s.spending_30d)), h("div", { class: "sub" }, `${s.failed} failed payments`)));
      const max = Math.max(...s.daily_spend.map((d) => d.amount), 1), totalCat = Math.max(...s.categories.map((c) => c.amount), 1);
      clear(mid,
        h("div", { class: "panel" }, h("header", {}, h("h2", {}, "Spending, last 14 days")),
          h("div", { class: "chart", role: "img", "aria-label": "Daily spending for the last 14 days" }, s.daily_spend.map((d, i) =>
            h("div", { class: "col", title: `${shortDate(d.date)} · ${money(d.amount)}` }, h("i", { style: { height: `${Math.max((d.amount / max) * 100, 1.5)}%` } }), h("span", {}, i % 2 === 0 ? shortDate(d.date) : ""))))),
        h("div", { class: "panel" }, h("header", {}, h("h2", {}, "Top categories")),
          h("div", { class: "cats", style: { paddingTop: "16px" } }, s.categories.length ? s.categories.map((c) => h("div", { class: "line" }, h("div", { class: "top" }, h("span", {}, c.name), h("b", { class: "num" }, money(c.amount))),
            h("div", { class: "track" }, h("i", { style: { width: `${(c.amount / totalCat) * 100}%` } })))) : h("div", { class: "hint" }, "No spending in this period."))));
    } catch (e) {
      clear(top, h("div", { style: { gridColumn: "1 / -1" } }, problem({ title: "We couldn't load your account summary", body: "Your money is safe. We just can't show your balance right now.", error: e, retry: loadSummary })));
      clear(mid);
    }
  };
  const loadRecent = async () => {
    try { const r = await api("/api/transactions", { params: { page_size: 6 } }); clear(recent, h("header", {}, h("h2", {}, "Recent transactions"), h("a", { class: "btn small", href: "#/transactions" }, "View all")), txnTable(r.items, { compact: true })); }
    catch (e) { clear(recent, h("header", {}, h("h2", {}, "Recent transactions")), h("div", { class: "pad" }, problem({ title: "Transactions are unavailable", body: "We couldn't load your latest activity.", error: e, retry: loadRecent }))); }
  };
  loadSummary(); loadRecent();
  return h("div", {}, head("Overview", "Your account at a glance"), top, mid, recent);
}

// ---------------------------------------------------------------- transactions
function transactions({ params }) {
  const query = { q: params.q ?? "", status: params.status ?? "", direction: params.direction ?? "", page: Number(params.page ?? 1) };
  const body = h("div", {}, skeletonRows(8));
  const apply = (patch) => go(`/transactions?${new URLSearchParams(Object.entries({ ...query, page: 1, ...patch }).filter(([, v]) => v && v !== 1))}`);
  const search = h("input", { class: "input", type: "search", placeholder: "Search payee, category or ID", value: query.q, "aria-label": "Search transactions", oninput: debounce(() => { query.q = search.value.trim(); query.page = 1; history.replaceState(null, "", `#/transactions?${new URLSearchParams(Object.entries(query).filter(([, v]) => v && v !== 1))}`); load(); }, 400) });
  const dir = h("select", { class: "input", "aria-label": "Direction", onchange: () => apply({ direction: dir.value }) }, [["", "All activity"], ["in", "Money in"], ["out", "Money out"]].map(([v, t]) => h("option", { value: v, selected: v === query.direction }, t)));
  const chips = h("div", { class: "chips", role: "group", "aria-label": "Status" }, [["", "All"], ["successful", "Successful"], ["pending", "Pending"], ["failed", "Failed"]].map(([v, t]) => h("button", { class: `chip${v === query.status ? " on" : ""}`, onclick: () => apply({ status: v }) }, t)));

  const load = async () => {
    clear(body, skeletonRows(8));
    const stopSlow = whenSlow(body, "Searching your transactions…", 1500);
    try {
      const r = await api("/api/transactions", { params: { ...query, page_size: 12 } });
      stopSlow();
      const pages = Math.max(Math.ceil(r.total / r.page_size), 1);
      clear(body, h("div", { class: "scroll", style: { overflowX: "auto" } }, txnTable(r.items)),
        h("div", { class: "pager" }, h("span", {}, `${r.total} transaction${r.total === 1 ? "" : "s"}`),
          h("div", { class: "btns" }, h("button", { class: "btn small", disabled: query.page <= 1, onclick: () => apply({ page: query.page - 1 }) }, "Previous"), h("span", { style: { alignSelf: "center" } }, `Page ${query.page} of ${pages}`), h("button", { class: "btn small", disabled: query.page >= pages, onclick: () => apply({ page: query.page + 1 }) }, "Next"))));
    } catch (e) {
      stopSlow();
      clear(body, h("div", { class: "pad" }, problem({ title: "We couldn't load your transactions", body: e.offline ? "We couldn't reach PayFlow. Check your connection and try again." : "Something went wrong on our side. Your payments aren't affected.", error: e, retry: load })));
    }
  };
  load();
  return h("div", {}, head("Transactions", "Search and filter your payment history", h("a", { class: "btn primary", href: "#/pay" }, icon("send", 16), "Send payment")),
    h("div", { class: "panel" }, h("div", { class: "toolbar" }, search, chips, dir), body));
}

// ---------------------------------------------------------------- transaction detail
function transactionPage({ args: [id] }) {
  const out = h("div", {}, h("div", { class: "panel skeleton", style: { height: "260px" } }));
  const load = async () => {
    try {
      const t = await api(`/api/transactions/${id}`);
      const rows = [["Transaction ID", t.id], ["Date", dateTime(t.created_at)], ["Category", t.category], ["Payment method", t.method], ["Reference", t.reference || "—"], ["Processing fee", t.fee ? money(t.fee) : "None"]];
      clear(out, h("div", { class: "detail" },
        h("div", { class: "panel" }, h("div", { class: "hero" }, h("div", { class: "who" }, h("div", { class: "logo" }, initials(t.payee)), h("div", {}, h("b", {}, t.payee), h("small", {}, t.amount > 0 ? "Received" : "Payment"))),
          h("div", { style: { textAlign: "right" } }, statusBadge(t.status), h("div", { class: "big num" }, signed(t)))),
          h("dl", { class: "kv" }, rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))),
        h("div", { class: "panel" }, h("header", {}, h("h2", {}, "Timeline")),
          h("ol", { class: "timeline", style: { paddingTop: "16px" } }, t.events.map((ev) => h("li", { class: t.status === "failed" && ev === t.events.at(-1) ? "bad" : "" }, ev.label, h("small", {}, dateTime(ev.at))))))));
    } catch (e) {
      clear(out, e.status === 404 ? h("div", { class: "panel empty" }, h("strong", {}, "Transaction not found"), "It may have been removed.") :
        problem({ title: "We couldn't load this payment", body: "Try again in a moment. The payment itself isn't affected.", error: e, retry: load }));
    }
  };
  load();
  return h("div", {}, h("a", { class: "btn small", href: "#/transactions", style: { marginBottom: "14px" } }, icon("left", 14), "All transactions"), head("Payment details"), out);
}

// ---------------------------------------------------------------- send a payment
const FAIL_KEY = "payment-failures";
const failures = () => Number(sessionStorage.getItem(FAIL_KEY) || 0);

function paymentProblem(e, retry) {
  const repeated = failures() >= 3;
  if (e.status === 422) return problem({ title: "Payment declined", body: "There isn't enough available balance for this payment. Lower the amount and try again.", error: e, soft: true });
  if (e.status === 400 || e.status === 409) return problem({ title: "Check the payment details", body: e.message, error: e, soft: true });
  if (repeated) return problem({ title: "We're having trouble processing payments", body: "Several attempts have failed. You haven't been charged. Please wait a few minutes before trying again, rather than resubmitting.", error: e, retry });
  if (e.status === 504 || e.status === 408 || e.slow) return problem({ title: "The payment is taking too long", body: "We haven't received confirmation, and you haven't been charged. Check Transactions before sending it again.", error: e, retry });
  if (e.status === 503 || e.offline) return problem({ title: "Payments are temporarily unavailable", body: "The payment service can't be reached right now. Nothing was sent. Please try again shortly.", error: e, retry });
  return problem({ title: "We couldn't process your payment", body: "Something went wrong on our side and the payment was not sent. You haven't been charged.", error: e, retry });
}

function pay({ params }) {
  const f = {
    payee: h("input", { class: "input", name: "payee", autocomplete: "off", placeholder: "Business or person", value: params.payee ?? "" }),
    amount: h("input", { class: "input", name: "amount", inputmode: "decimal", placeholder: "0.00", autocomplete: "off" }),
    reference: h("input", { class: "input", name: "reference", placeholder: "e.g. Invoice 1042", maxlength: 60 }),
    method: h("select", { class: "input", name: "method" }, ["Visa •••• 4242", "Mastercard •••• 8210", "Bank transfer"].map((m) => h("option", {}, m))),
  };
  const errs = Object.fromEntries(Object.keys(f).map((k) => [k, h("div", { class: "field-error", hidden: true })]));
  const outcome = h("div", {}), box = h("div", {});
  const sumAmount = h("dd", { class: "num" }, "€0.00"), sumFee = h("dd", { class: "num" }, "€0.00"), sumTotal = h("dd", { class: "num" }, "€0.00");
  const parsed = () => Number(f.amount.value.replace(",", "."));
  const refresh = () => { const a = Number.isFinite(parsed()) ? Math.max(parsed(), 0) : 0; sumAmount.textContent = money(a); sumFee.textContent = money(a * 0.0125); sumTotal.textContent = money(a); };
  f.amount.addEventListener("input", refresh);
  const fail = (key, text) => { f[key].setAttribute("aria-invalid", "true"); errs[key].hidden = false; errs[key].textContent = text; return false; };
  const submit = h("button", { class: "btn primary block", type: "submit" }, icon("lock", 16), "Send payment");

  const form = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); clear(outcome);
    Object.values(f).forEach((i) => i.removeAttribute("aria-invalid")); Object.values(errs).forEach((x) => { x.hidden = true; });
    let ok = true;
    if (f.payee.value.trim().length < 2) ok = fail("payee", "Enter who you're paying");
    if (!(parsed() > 0)) ok = fail("amount", "Enter an amount above €0.00"); else if (parsed() > 5000) ok = fail("amount", "Payments are limited to €5,000.00");
    if (!ok) return f[Object.keys(errs).find((k) => !errs[k].hidden)].focus();
    submit.disabled = true; clear(submit, h("span", { class: "spinner" }), "Processing payment…");
    const stopSlow = whenSlow(outcome, "Still processing. Please don't close this page or send the payment again…", 2000);
    try {
      const receipt = await api("/api/payments", { method: "POST", body: { payee: f.payee.value.trim(), amount: Math.round(parsed() * 100) / 100, reference: f.reference.value.trim(), method: f.method.value } });
      stopSlow(); sessionStorage.removeItem(FAIL_KEY);
      clear(box, h("div", { class: "panel success" }, h("div", { class: "tick" }, icon("check", 28)), h("h2", {}, "Payment sent"), h("p", {}, `${money(Math.abs(receipt.amount))} to ${receipt.payee} · ${receipt.id}`),
        h("p", { style: { marginTop: "-8px" } }, `New balance ${money(receipt.balance)}`),
        h("div", { class: "actions" }, h("a", { class: "btn primary", href: `#/transactions/${receipt.id}` }, "View payment"), h("button", { class: "btn", onclick: () => go("/pay?again=" + Date.now()) }, "Send another"))));
    } catch (err) {
      stopSlow(); if (err.status !== 422 && err.status !== 400) sessionStorage.setItem(FAIL_KEY, String(failures() + 1));
      submit.disabled = false; clear(submit, icon("lock", 16), "Send payment");
      clear(outcome, paymentProblem(err, () => form.requestSubmit()));
    }
  } },
    h("div", { class: "form-grid" },
      h("label", { class: "field full" }, h("span", {}, "Pay to"), f.payee, errs.payee),
      h("label", { class: "field" }, h("span", {}, "Amount"), h("div", { class: "amountbox" }, h("span", {}, "€"), f.amount), errs.amount),
      h("label", { class: "field" }, h("span", {}, "Pay from"), f.method),
      h("label", { class: "field full" }, h("span", {}, "Reference (optional)"), f.reference, errs.reference)),
    h("div", { style: { marginTop: "18px" } }, outcome, submit),
    h("div", { class: "hint", style: { marginTop: "10px" } }, "This is a simulated payment. No money moves."));

  clear(box, h("div", { class: "panel" }, h("header", {}, h("h2", {}, "Payment details")), h("div", { class: "pad" }, form)));
  return h("div", {}, head("Send payment", "Pay a supplier, contractor or colleague"),
    h("div", { class: "pay" }, box, h("div", { class: "panel summary" }, h("header", {}, h("h2", {}, "Summary")),
      h("dl", { class: "kv", style: { paddingTop: "10px" } }, h("dt", {}, "Amount"), sumAmount, h("dt", {}, "Includes processing fee (1.25%)"), sumFee, h("div", { class: "total", style: { display: "contents" } }, h("dt", {}, "Total debited"), sumTotal)),
      h("div", { class: "pad hint" }, "You are debited the amount you enter. The processing fee is included in it."))));
}

router([["/", overview], ["/transactions", transactions], ["/transactions/(txn_\\d+)", transactionPage], ["/pay", pay]], view, paintNav);
