import { api, buildInfo, clear, go, h, icon, money, problem, router, toast, whenSlow } from "/shared/ui.js";
import { logo, venueArt } from "/shared/art.js";

const view = h("main", { id: "view" });
const nav = h("nav", { "aria-label": "Main" });
const versionNote = h("span", {});
const AMENITY_ICON = { "Free Wi-Fi": "wifi", "Breakfast included": "coffee", "Infinity pool": "pool", Spa: "spa", "Free parking": "car", "Rooftop terrace": "pin", "Air conditioning": "check", Restaurant: "coffee", Bar: "coffee" };

const ART_BY_ID = ["terrace", "mirador", "inn", "villa", "canal", "lodge", "seaview", "courtyard"];
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (iso, days) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + days); return ymd(d); };
const today = () => ymd(new Date());
const day = (iso, long = false) => new Intl.DateTimeFormat("en-IE", long ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00`));
const nightsLabel = (n) => `${n} night${n === 1 ? "" : "s"}`;
const scoreWord = (s) => (s >= 9 ? "Exceptional" : s >= 8.5 ? "Excellent" : s >= 8 ? "Very good" : "Good");
const defaults = () => ({ destination: "", check_in: plus(today(), 14), check_out: plus(today(), 17), guests: "2" });
const dates = (p) => ({ check_in: p.check_in || defaults().check_in, check_out: p.check_out || defaults().check_out, guests: p.guests || "2" });
const query = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v != null)).toString();

function paintNav(path = "/") {
  clear(nav,
    h("a", { href: "#/", class: path === "/" ? "on" : "" }, "Stays"),
    h("a", { href: "#/search", class: path === "/search" ? "on" : "" }, "Destinations"),
    h("a", { href: "#/bookings", class: path === "/bookings" ? "on" : "" }, "My bookings"),
    h("a", { href: "#/bookings", class: "btn small" }, icon("user", 16), "Account"));
}
document.getElementById("app").append(
  h("header", { class: "top" }, h("div", { class: "wrap top-row" }, h("a", { href: "#/", "aria-label": "BookEase home" }, logo.bookease()), nav,
    h("button", { class: "menu-btn", "aria-label": "Menu", onclick: () => nav.classList.toggle("open") }, icon("menu", 24)))),
  view,
  h("footer", { class: "site" }, h("div", { class: "wrap" },
    h("div", { class: "cols" }, h("div", {}, logo.bookease("#fff"), h("p", { style: { marginTop: "10px", maxWidth: "260px" } }, "Hotels, apartments and guesthouses across Europe, with free cancellation on most stays.")),
      ["Explore", "Support", "Company"].map((t, i) => h("div", {}, h("h4", {}, t), [["Lisbon", "Barcelona", "Dublin", "Rome"], ["Help centre", "Cancel a booking", "Contact us"], ["About BookEase", "Careers", "Press"]][i].map((l) => h("a", { href: i === 0 ? `#/search?destination=${l}` : "#/" }, l))))),
    h("div", { class: "legal" }, h("span", {}, "© 2026 BookEase Travel Ltd."), versionNote))));
buildInfo().then((i) => { versionNote.textContent = i.version ? `Build ${i.version}` : ""; });
addEventListener("click", (e) => { if (e.target.closest("nav a")) nav.classList.remove("open"); });

// ---------------------------------------------------------------- components
function searchForm(values, floating = false) {
  const dest = h("input", { name: "destination", placeholder: "City or property", value: values.destination ?? "", autocomplete: "off", list: "cities" });
  const cin = h("input", { type: "date", name: "check_in", value: values.check_in, min: today() });
  const cout = h("input", { type: "date", name: "check_out", value: values.check_out, min: today() });
  const guests = h("select", { name: "guests" }, [1, 2, 3, 4, 5, 6].map((n) => h("option", { value: n, selected: String(n) === String(values.guests) }, `${n} guest${n > 1 ? "s" : ""}`)));
  cin.addEventListener("change", () => { if (cout.value <= cin.value) cout.value = plus(cin.value, 1); cout.min = plus(cin.value, 1); });
  const msg = h("div", { class: "field-error", style: { padding: "6px 12px 0" }, hidden: true });
  const form = h("form", { class: `searchbox${floating ? " floating" : ""}`, role: "search", onsubmit: (e) => {
    e.preventDefault();
    if (!cin.value || !cout.value) { msg.hidden = false; msg.textContent = "Choose your check-in and check-out dates."; return; }
    if (cout.value <= cin.value) { msg.hidden = false; msg.textContent = "Check-out must be after check-in."; return; }
    go(`/search?${query({ destination: dest.value.trim(), check_in: cin.value, check_out: cout.value, guests: guests.value })}`);
  } },
    h("label", {}, h("span", {}, icon("pin", 15), "Where to?"), dest), h("label", {}, h("span", {}, icon("calendar", 15), "Check-in"), cin), h("label", {}, h("span", {}, icon("calendar", 15), "Check-out"), cout),
    h("label", {}, h("span", {}, icon("users", 15), "Guests"), guests), h("button", { class: "btn primary", type: "submit" }, icon("search", 18), "Search"),
    h("datalist", { id: "cities" }, ["Lisbon", "Barcelona", "Dublin", "Rome", "Amsterdam", "Edinburgh"].map((c) => h("option", { value: c }))));
  return h("div", {}, form, msg);
}

const scoreBlock = (v) => h("div", { class: "score" }, h("b", {}, v.rating.toFixed(1)), h("div", {}, h("span", {}, scoreWord(v.rating)), h("br", {}), h("small", {}, `${v.reviews.toLocaleString("en-IE")} reviews`)));
function venueCard(v, q) {
  return h("a", { class: "vcard", href: `#/venue/${v.id}?${q}` }, h("div", { class: "pic" }, venueArt(v.art, v.id)),
    h("div", { class: "info" }, h("h3", {}, v.name), h("div", { class: "loc" }, icon("pin", 14), `${v.city}, ${v.country}`),
      h("div", { class: "foot" }, scoreBlock(v), h("div", { class: "price" }, h("small", {}, "from"), h("b", {}, money(v.from_price, "EUR").replace(/\.00$/, "")), h("small", {}, "per night")))));
}
const cardsLoading = (n = 3, cls = "cards3") => h("div", { class: cls, "aria-busy": "true" }, Array.from({ length: n }, () => h("div", { class: "skeleton", style: { height: "250px", borderRadius: "10px" } })));
const failure = (e, retry, what = "stays") => problem({ title: `We couldn't load ${what}`, body: e.offline ? "We couldn't reach BookEase. Check your connection and try again." : "Something went wrong on our side. Your existing bookings aren't affected.", error: e, retry });

// ---------------------------------------------------------------- home
function home() {
  const q = query(dates({}));
  const dests = h("div", {}, cardsLoading(4, "dest-grid")), picks = h("div", {}, cardsLoading());
  const load = async () => {
    try {
      const r = await api("/api/venues", { params: { sort: "rating" } });
      const first = new Map(); r.items.forEach((v) => first.has(v.city) || first.set(v.city, v));
      clear(dests, h("div", { class: "dest-grid" }, [...first.values()].slice(0, 4).map((v) => h("a", { class: "dest", href: `#/search?${query({ destination: v.city, ...dates({}) })}` }, venueArt(v.art, v.id + 3), h("div", {}, h("b", {}, v.city), h("small", {}, `${((n) => `${n} ${n === 1 ? "stay" : "stays"}`)(r.items.filter((x) => x.city === v.city).length)} · from €${Math.min(...r.items.filter((x) => x.city === v.city).map((x) => x.from_price))}`))))));
      clear(picks, h("div", { class: "cards3" }, r.items.slice(0, 3).map((v) => venueCard(v, q))));
    } catch (e) { clear(dests); clear(picks, failure(e, load)); }
  };
  load();
  return h("div", {}, h("section", { class: "hero" }, h("div", { class: "wrap" }, h("h1", {}, "Find your next stay"), h("p", {}, "Hotels, apartments and guesthouses with free cancellation on most bookings."))),
    h("div", { class: "wrap" }, (() => { const f = searchForm(defaults(), true); return f; })(),
      h("section", { class: "section" }, h("h2", {}, "Popular destinations"), dests), h("section", { class: "section" }, h("h2", {}, "Guest favourites"), picks),
      h("div", { class: "perks" }, [["shield", "Free cancellation", "On most rooms, up to 48 hours before check-in."], ["card", "Pay at the property", "No booking fees and no card charged today."], ["star", "Verified reviews", "Only guests who stayed can leave a review."]].map(([i, t, s]) => h("div", {}, icon(i, 26), h("div", {}, h("b", {}, t), h("span", {}, s)))))));
}

// ---------------------------------------------------------------- search results
function search({ params }) {
  const values = { destination: params.destination ?? "", ...dates(params) };
  const list = h("div", {}, cardsLoading(3, "")), filtersBox = h("aside", { class: "filters" }), heading = h("h1", {});
  const state = { items: [], kinds: new Set(), onlyAvailable: false };
  const sort = h("select", { class: "input", "aria-label": "Sort results", onchange: () => load() }, [["recommended", "Recommended"], ["price_asc", "Price: low to high"], ["rating", "Top rated"]].map(([v, t]) => h("option", { value: v }, t)));
  const nights = Math.max(Math.round((new Date(values.check_out) - new Date(values.check_in)) / 864e5), 1);

  const paint = () => {
    const rows = state.items.filter((v) => (!state.kinds.size || state.kinds.has(v.kind)) && (!state.onlyAvailable || v.available));
    const q = query({ check_in: values.check_in, check_out: values.check_out, guests: values.guests });
    heading.textContent = `${values.destination || "All destinations"}: ${rows.length} propert${rows.length === 1 ? "y" : "ies"} found`;
    clear(list, rows.length ? rows.map((v) => h("a", { class: `listing${v.available ? "" : " sold"}`, href: `#/venue/${v.id}?${q}` },
      h("div", { class: "pic" }, venueArt(v.art, v.id)),
      h("div", { class: "mid" }, h("h3", {}, v.name), h("div", { class: "kind" }, icon("pin", 14), `${v.city}, ${v.country} · ${v.kind}`), h("p", {}, v.description), h("div", { class: "tags" }, v.amenities.slice(0, 3).map((a) => h("span", { class: "badge" }, a)))),
      h("div", { class: "side" }, scoreBlock(v),
        v.available ? h("div", { class: "price" }, h("small", {}, `${nightsLabel(nights)}, ${values.guests} guest${values.guests === "1" ? "" : "s"}`), h("b", {}, money((v.price_from ?? 0) * nights).replace(/\.00$/, "")), h("small", {}, `from ${money(v.price_from).replace(/\.00$/, "")} per night`),
          v.rooms_left <= 2 && h("div", { class: "avail warn" }, `Only ${v.rooms_left} left`)) : h("div", { class: "avail bad" }, "Sold out for your dates")))) :
      h("div", { class: "card empty" }, h("strong", {}, "No properties match your search"), "Try different dates or another destination."));
  };
  const paintFilters = () => {
    const kinds = [...new Set(state.items.map((v) => v.kind))].sort();
    clear(filtersBox, h("div", { class: "grp" }, h("h3", {}, "Availability"), h("label", {}, h("input", { type: "checkbox", checked: state.onlyAvailable, onchange: (e) => { state.onlyAvailable = e.target.checked; paint(); } }), "Only show available")),
      h("div", { class: "grp" }, h("h3", {}, "Property type"), kinds.map((k) => h("label", {}, h("input", { type: "checkbox", checked: state.kinds.has(k), onchange: (e) => { e.target.checked ? state.kinds.add(k) : state.kinds.delete(k); paint(); } }), k))));
  };
  async function load() {
    clear(list, cardsLoading(3, ""));
    const stopSlow = whenSlow(list, "Checking availability for your dates…", 1500);
    try {
      const r = await api("/api/venues", { params: { destination: values.destination, ...values, sort: sort.value } });
      stopSlow(); state.items = r.items; paintFilters(); paint();
    } catch (e) {
      stopSlow(); heading.textContent = values.destination || "All destinations";
      clear(list, problem({ title: "We couldn't check availability", body: e.offline ? "We couldn't reach BookEase. Check your connection and try again." : "Something went wrong while searching. Please try again in a moment.", error: e, retry: load }));
    }
  }
  load();
  return h("div", { class: "wrap" }, h("div", { style: { paddingTop: "18px" } }, searchForm(values)),
    h("div", { class: "results-layout" }, filtersBox, h("div", {}, h("div", { class: "results-head" }, heading, sort), list)));
}

// ---------------------------------------------------------------- venue page
function venuePage({ args: [id], params }) {
  const values = dates(params);
  const top = h("div", {}, h("div", { class: "skeleton", style: { height: "340px", borderRadius: "12px" } })), rooms = h("div", {}), side = h("div", {});
  const nights = Math.max(Math.round((new Date(values.check_out) - new Date(values.check_in)) / 864e5), 1);

  const loadRooms = async () => {
    clear(rooms, h("div", { class: "card pad" }, h("div", { class: "skeleton", style: { height: "120px" } })));
    const stopSlow = whenSlow(rooms, "Checking room availability…", 1500);
    try {
      const r = await api(`/api/venues/${id}/availability`, { params: values });
      stopSlow();
      const reserve = (room) => go(`/reserve/${id}?${query({ room: room.id, ...values })}`);
      clear(rooms, h("div", { class: "card", style: { overflow: "hidden" } }, h("div", { class: "pad", style: { padding: "16px 18px 6px" } }, h("h2", {}, "Choose your room"), h("p", { class: "hint" }, `${day(values.check_in)} to ${day(values.check_out)} · ${nightsLabel(r.nights)} · ${values.guests} guest${values.guests === "1" ? "" : "s"}`)),
        h("table", { class: "rooms" }, h("thead", {}, h("tr", {}, h("th", {}, "Room"), h("th", {}, "Sleeps"), h("th", { class: "right" }, "Price"), h("th", {}, ""))),
          h("tbody", {}, r.rooms.map((room) => h("tr", {}, h("td", {}, h("b", {}, room.name), room.available && room.rooms_left <= 2 && h("div", { class: "avail warn" }, `Only ${room.rooms_left} left`)),
            h("td", {}, h("span", { style: { display: "inline-flex", gap: "4px", alignItems: "center" } }, icon("users", 15), room.capacity), !room.fits && h("div", { class: "hint" }, "Too small for your group")),
            h("td", { class: "right" }, h("b", {}, money(room.total).replace(/\.00$/, "")), h("div", { class: "hint" }, `${money(room.price_per_night)} per night`)),
            h("td", { class: "right" }, room.available ? h("button", { class: "btn primary small", onclick: () => reserve(room) }, "Reserve") : h("span", { class: "avail bad" }, room.fits ? "Sold out" : "Unavailable"))))))));
    } catch (e) {
      stopSlow();
      clear(rooms, problem({ title: "We couldn't check availability", body: e.offline ? "We couldn't reach BookEase." : "Room availability isn't loading right now. Please try again.", error: e, retry: loadRooms }));
    }
  };
  const load = async () => {
    try {
      const v = await api(`/api/venues/${id}`);
      document.title = `${v.name} · BookEase`;
      clear(top, h("div", { class: "gallery" }, [0, 1, 2].map((n) => h("div", {}, venueArt(v.art, v.id + n * 2)))));
      clear(side, h("div", { class: "card pad sticky" }, h("div", { class: "sumrow" }, h("span", { class: "hint" }, "From"), h("span", {}, h("b", { style: { fontSize: "22px" } }, money(v.from_price).replace(/\.00$/, "")), " / night")),
        h("div", { class: "mini-form", style: { marginTop: "12px" } }, searchMini(v.id, values)), h("div", { class: "hint" }, "Free cancellation on most rooms. No payment needed today.")));
      clear(info, h("div", { class: "card pad" }, h("div", { class: "vhead" }, h("div", {}, h("h1", {}, v.name), h("div", { class: "hint", style: { marginTop: "4px", display: "flex", gap: "4px", alignItems: "center" } }, icon("pin", 14), `${v.city}, ${v.country} · ${v.kind}`)), scoreBlock(v)),
        h("p", { style: { margin: "14px 0", fontSize: "15px" } }, v.description), h("h2", { style: { fontSize: "15px", margin: "6px 0 10px" } }, "Most popular facilities"),
        h("div", { class: "facts" }, v.amenities.map((a) => h("div", {}, icon(AMENITY_ICON[a] ?? "check", 18), a)))));
      loadRooms();
    } catch (e) {
      clear(top, e.status === 404 ? h("div", { class: "card empty" }, h("strong", {}, "We couldn't find that property"), h("a", { class: "btn", href: "#/search" }, "Browse stays")) : failure(e, load, "this property"));
      clear(rooms);
    }
  };
  const info = h("div", {});
  load();
  return h("div", { class: "wrap" }, h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Home"), "›", h("a", { href: `#/search?${query(values)}` }, "Search"), "›", "Property"), top,
    h("div", { class: "vlayout" }, h("div", { class: "stack" }, info, rooms), side));
}

function searchMini(id, values) {
  const cin = h("input", { class: "input", type: "date", value: values.check_in, min: today(), "aria-label": "Check-in" }), cout = h("input", { class: "input", type: "date", value: values.check_out, min: today(), "aria-label": "Check-out" });
  const guests = h("select", { class: "input", "aria-label": "Guests" }, [1, 2, 3, 4, 5, 6].map((n) => h("option", { value: n, selected: String(n) === String(values.guests) }, `${n} guest${n > 1 ? "s" : ""}`)));
  const msg = h("div", { class: "field-error", hidden: true }, "Check-out must be after check-in.");
  return [h("div", { class: "two" }, cin, cout), guests, msg, h("button", { class: "btn primary block", onclick: () => { if (cout.value <= cin.value) { msg.hidden = false; return; } go(`/venue/${id}?${query({ check_in: cin.value, check_out: cout.value, guests: guests.value })}`); } }, "Check availability")];
}

// ---------------------------------------------------------------- reservation
const stepper = (n) => h("div", { class: "steps" }, ["Your selection", "Your details", "Confirmation"].map((t, i) => [i > 0 && h("hr", {}), h("span", { class: i < n ? "on" : "", style: { display: "inline-flex", gap: "6px", alignItems: "center" } }, h("i", {}, i + 1), t)]));

function reserve({ args: [id], params }) {
  const values = dates(params), body = h("div", {});
  clear(body, h("div", { class: "card pad" }, h("div", { class: "skeleton", style: { height: "260px" } })));
  const load = async () => {
    try {
      const [v, a] = await Promise.all([api(`/api/venues/${id}`), api(`/api/venues/${id}/availability`, { params: values })]);
      const room = a.rooms.find((r) => r.id === params.room);
      if (!room) return clear(body, h("div", { class: "card empty" }, h("strong", {}, "Choose a room first"), h("a", { class: "btn", href: `#/venue/${id}?${query(values)}` }, "Back to rooms")));
      const f = { name: h("input", { class: "input", name: "name", autocomplete: "name" }), email: h("input", { class: "input", name: "email", type: "email", autocomplete: "email", placeholder: "you@example.com" }), requests: h("textarea", { class: "input", name: "requests", rows: 3, maxlength: 200, placeholder: "Early check-in, quiet room, cot…" }) };
      const errs = { name: h("div", { class: "field-error", hidden: true }), email: h("div", { class: "field-error", hidden: true }) };
      const result = h("div", {}), submit = h("button", { class: "btn primary block", type: "submit", style: { minHeight: "46px" } }, "Confirm reservation");
      const bad = (k, t) => { f[k].setAttribute("aria-invalid", "true"); errs[k].hidden = false; errs[k].textContent = t; return false; };
      const form = h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); clear(result);
        Object.values(f).forEach((i) => i.removeAttribute("aria-invalid")); Object.values(errs).forEach((x) => { x.hidden = true; });
        let ok = true;
        if (f.name.value.trim().length < 2) ok = bad("name", "Enter the lead guest's full name");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) ok = bad("email", "Enter a valid email address");
        if (!ok) return (f.name.getAttribute("aria-invalid") ? f.name : f.email).focus();
        submit.disabled = true; clear(submit, h("span", { class: "spinner" }), "Confirming your reservation…");
        const stopSlow = whenSlow(result, "Still confirming. Please don't refresh or book again, we're holding your room.", 2000);
        try {
          const r = await api("/api/reservations", { method: "POST", body: { venue_id: Number(id), room_id: room.id, check_in: values.check_in, check_out: values.check_out, guests: Number(values.guests), name: f.name.value.trim(), email: f.email.value.trim(), requests: f.requests.value.trim() } });
          stopSlow(); sessionStorage.setItem("reservation", JSON.stringify(r)); go("/confirmation");
        } catch (err) {
          stopSlow(); submit.disabled = false; clear(submit, "Confirm reservation");
          clear(result, err.status === 409 ? problem({ title: "That room has just been taken", body: "Another guest booked it while you were completing your details. Choose another room or different dates.", error: err, soft: true })
            : err.status === 422 ? problem({ title: "Check your dates", body: err.message, error: err, soft: true })
            : err.status === 503 || err.offline ? problem({ title: "Reservations are temporarily unavailable", body: "We can't take bookings right now and your room hasn't been reserved. Please try again in a few minutes.", error: err, retry: () => form.requestSubmit() })
            : problem({ title: "We couldn't complete your reservation", body: "Something went wrong on our side. Your room hasn't been booked and you haven't been charged.", error: err, retry: () => form.requestSubmit() }));
        }
      } },
        h("div", { class: "form-grid" }, h("label", { class: "field full" }, h("span", {}, "Lead guest full name"), f.name, errs.name), h("label", { class: "field full" }, h("span", {}, "Email address"), f.email, errs.email, h("div", { class: "hint" }, "We'll send your confirmation here.")),
          h("label", { class: "field full" }, h("span", {}, "Special requests (optional)"), f.requests)),
        h("div", { style: { marginTop: "16px" } }, result, submit), h("div", { class: "hint", style: { marginTop: "10px" } }, "This is a simulated reservation. No payment is taken."));
      clear(body, h("div", { class: "reserve-layout" }, h("div", { class: "card pad" }, h("h2", {}, "Your details"), form),
        h("aside", { class: "card pad sticky" }, h("div", { class: "pic", style: { aspectRatio: "16/8", borderRadius: "8px", overflow: "hidden", marginBottom: "12px" } }, venueArt(v.art, v.id)), h("b", { style: { fontSize: "16px" } }, v.name), h("div", { class: "hint", style: { marginBottom: "12px" } }, `${v.city}, ${v.country}`),
          h("div", { class: "sumrow" }, h("span", {}, "Check-in"), h("b", {}, day(a.check_in, true))), h("div", { class: "sumrow" }, h("span", {}, "Check-out"), h("b", {}, day(a.check_out, true))), h("div", { class: "sumrow" }, h("span", {}, "Guests"), h("b", {}, values.guests)),
          h("div", { class: "sumrow" }, h("span", {}, "Room"), h("b", {}, room.name)), h("div", { class: "sumrow" }, h("span", {}, `${nightsLabel(a.nights)} × ${money(room.price_per_night)}`), h("span", {}, money(room.total))),
          h("div", { class: "sumrow total" }, h("span", {}, "Total"), h("span", {}, money(room.total))), h("div", { class: "hint" }, "Taxes included. Pay at the property."))));
    } catch (e) { clear(body, problem({ title: "We couldn't load your reservation", body: e.status === 404 ? "We couldn't find that property." : "Please try again in a moment.", error: e, retry: e.status === 404 ? undefined : load })); }
  };
  load();
  return h("div", { class: "wrap" }, stepper(2), body);
}

function confirmation() {
  const r = JSON.parse(sessionStorage.getItem("reservation") || "null");
  if (!r) return h("div", { class: "wrap" }, h("div", { class: "card empty", style: { margin: "40px 0" } }, h("strong", {}, "No recent reservation"), h("a", { class: "btn primary", href: "#/" }, "Find a stay")));
  const row = (a, b) => h("div", { class: "sumrow" }, h("span", {}, a), h("b", {}, b));
  return h("div", { class: "wrap" }, stepper(3), h("div", { class: "done" }, h("div", { class: "tick" }, icon("check", 32)), h("h1", {}, `You're booked in ${r.city}`), h("p", { style: { color: "var(--muted)", marginTop: "6px" } }, `A confirmation has been sent to ${r.email}.`),
    h("div", { class: "card" }, h("div", { class: "code" }, h("span", {}, "Confirmation number"), h("b", {}, r.code)),
      h("div", { class: "pad" }, h("b", { style: { fontSize: "17px" } }, r.venue), h("div", { class: "hint", style: { marginBottom: "10px" } }, r.room), row("Check-in", day(r.check_in, true)), row("Check-out", day(r.check_out, true)), row("Guests", r.guests), row("Length of stay", nightsLabel(r.nights)), h("div", { class: "sumrow total" }, h("span", {}, "Total to pay at property"), h("span", {}, money(r.total))))),
    h("div", { style: { display: "flex", gap: "10px", justifyContent: "center" } }, h("a", { class: "btn primary", href: "#/bookings" }, "View my bookings"), h("a", { class: "btn", href: "#/" }, "Book another stay"))));
}

// ---------------------------------------------------------------- my bookings
function bookings() {
  const list = h("div", {}, cardsLoading(2, ""));
  const load = async () => {
    try {
      const r = await api("/api/reservations");
      clear(list, r.items.length ? r.items.map((b) => h("div", { class: "booking" }, h("div", { class: "pic" }, venueArt(ART_BY_ID[b.venue_id - 1] ?? "terrace", b.venue_id)),
        h("div", { class: "mid" }, h("b", { style: { fontSize: "16px" } }, b.venue), h("div", { class: "hint" }, `${b.city} · ${b.room}`), h("div", { style: { marginTop: "8px" } }, `${day(b.check_in)} to ${day(b.check_out)} · ${nightsLabel(b.nights)} · ${b.guests} guest${b.guests > 1 ? "s" : ""}`), h("div", { class: "hint" }, `Confirmation ${b.code}`)),
        h("div", { class: "end" }, h("span", { class: "badge good" }, "Confirmed"), h("div", {}, h("b", {}, money(b.total)), h("div", {}, h("button", { class: "btn small", style: { marginTop: "8px" }, onclick: async (e) => {
          e.target.disabled = true;
          try { await api(`/api/reservations/${b.code}`, { method: "DELETE" }); toast("Booking cancelled"); load(); } catch (err) { e.target.disabled = false; toast("We couldn't cancel this booking. Please try again.", "bad"); }
        } }, "Cancel booking")))))) : h("div", { class: "card empty" }, h("strong", {}, "You have no bookings yet"), "When you book a stay it will appear here.", h("div", { style: { marginTop: "14px" } }, h("a", { class: "btn primary", href: "#/" }, "Find a stay"))));
    } catch (e) { clear(list, failure(e, load, "your bookings")); }
  };
  load();
  return h("div", { class: "wrap", style: { padding: "28px 20px 50px", minHeight: "55vh" } }, h("h1", { style: { fontSize: "24px", marginBottom: "16px" } }, "My bookings"), list);
}

router([["/", home], ["/search", search], ["/venue/(\\d+)", venuePage], ["/reserve/(\\d+)", reserve], ["/confirmation", confirmation], ["/bookings", bookings]], view, paintNav);
