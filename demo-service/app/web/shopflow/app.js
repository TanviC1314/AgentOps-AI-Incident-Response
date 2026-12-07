import { api, buildInfo, clear, go, h, icon, money, problem, router, stars, toast, whenSlow } from "/shared/ui.js";
import { logo, productArt } from "/shared/art.js";

const view = h("main", { class: "wrap", id: "view" });
const state = { cart: null, wishlist: new Set(JSON.parse(localStorage.getItem("wishlist") || "[]")) };
const CATEGORIES = ["Electronics", "Fashion", "Home", "Accessories"];
const saveWishlist = () => localStorage.setItem("wishlist", JSON.stringify([...state.wishlist]));
let rerender = () => {};

// ---------------------------------------------------------------- shell
const cartCount = h("span", { class: "count", hidden: true });
const wishCount = h("span", { class: "count", hidden: true });
const searchInput = h("input", { type: "search", name: "q", placeholder: "Search products, brands and categories", "aria-label": "Search ShopFlow", autocomplete: "off" });
const searchCat = h("select", { "aria-label": "Search category" }, h("option", { value: "" }, "All"), CATEGORIES.map((c) => h("option", { value: c }, c)));
const nav = h("nav", { class: "cats", "aria-label": "Categories" }, h("div", { class: "wrap" }));
const versionNote = h("span", {});

function paintNav(path = "/") {
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  const links = [["All products", "#/shop", path === "/shop" && !q.get("category") && !q.get("deals")], ...CATEGORIES.map((c) => [c, `#/shop?category=${c}`, q.get("category") === c]), ["Deals", "#/shop?deals=1&sort=discount", !!q.get("deals")]];
  clear(nav.firstChild, links.map(([text, href, on]) => h("a", { href, class: `${on ? "on" : ""}${text === "Deals" ? " sale" : ""}` }, text)));
  cartCount.hidden = !state.cart?.count;
  cartCount.textContent = state.cart?.count ?? "";
  wishCount.hidden = !state.wishlist.size;
  wishCount.textContent = state.wishlist.size;
}
const currentPath = () => location.hash.slice(1).split("?")[0] || "/";

// The server keeps the cart in memory, so a restarted instance comes back with an empty one. Like a real shop that
// saves the basket on the device, keep a copy in the browser and put it back when the server has lost it.
const CART_KEY = "shopflow-cart";
const remember = (cart) => {
  try { localStorage.setItem(CART_KEY, JSON.stringify(cart.lines.map((l) => [l.product.id, l.quantity]))); } catch { /* storage unavailable */ }
  return cart;
};
let loadingCart = null;
function loadCart() {
  // Concurrent callers (the page and the header) share one load so the saved cart is only restored once.
  loadingCart ??= (async () => {
    let cart = await api("/api/cart");
    if (!cart.lines.length) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); } catch { /* ignore */ }
      for (const [product_id, quantity] of saved) cart = await api("/api/cart/items", { method: "POST", body: { product_id, quantity } });
    }
    return remember(cart);
  })().finally(() => { loadingCart = null; });
  return loadingCart;
}

async function refreshCart() {
  try { state.cart = await loadCart(); } catch { /* a page that needs the cart reports its own failure */ }
  paintNav(currentPath());
  return state.cart;
}

const footerColumn = (title, items) => h("div", {}, h("h4", {}, title), items.map((t) => h("a", { href: CATEGORIES.includes(t) ? `#/shop?category=${t}` : "#/" }, t)));
document.getElementById("app").append(
  h("div", { class: "promo-strip" }, h("b", {}, "Free delivery"), " on orders over €50 · 30-day returns · Autumn sale now on"),
  h("header", { class: "top" },
    h("div", { class: "wrap top-row" },
      h("a", { href: "#/", class: "logo", "aria-label": "ShopFlow home" }, logo.shopflow()),
      h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); go(`/shop?${new URLSearchParams({ q: searchInput.value.trim(), ...(searchCat.value ? { category: searchCat.value } : {}) })}`); } },
        searchCat, searchInput, h("button", { type: "submit", "aria-label": "Search" }, icon("search", 20))),
      h("div", { class: "actions" },
        h("a", { class: "action", href: "#/", "aria-label": "Account" }, icon("user", 22), h("span", {}, "Account")),
        h("a", { class: "action", href: "#/wishlist", "aria-label": "Wishlist" }, icon("heart", 22), h("span", {}, "Wishlist"), wishCount),
        h("a", { class: "action", href: "#/cart", "aria-label": "Shopping cart" }, icon("cart", 22), h("span", {}, "Cart"), cartCount))),
    nav),
  view,
  h("footer", { class: "site" }, h("div", { class: "wrap" },
    h("div", { class: "cols" },
      h("div", {}, logo.shopflow("#fff"), h("p", { style: { marginTop: "12px", maxWidth: "260px" } }, "Everyday tech, fashion and home essentials, delivered across Ireland and the EU.")),
      footerColumn("Shop", CATEGORIES), footerColumn("Help", ["Delivery", "Returns", "Contact us", "Size guide"]), footerColumn("Company", ["About ShopFlow", "Careers", "Sustainability", "Press"])),
    h("div", { class: "legal" }, h("span", {}, "© 2026 ShopFlow Retail Ltd. All rights reserved."), versionNote))),
);
buildInfo().then((i) => { versionNote.textContent = i.version ? `Build ${i.version}` : ""; });

// ---------------------------------------------------------------- components
const loadingGrid = (n = 8) => h("div", { class: "grid", "aria-busy": "true" }, Array.from({ length: n }, () => h("div", {},
  h("div", { class: "skeleton", style: { aspectRatio: "1", borderRadius: "10px" } }), h("div", { class: "skeleton", style: { height: "14px", margin: "12px 0 6px", width: "80%" } }), h("div", { class: "skeleton", style: { height: "14px", width: "40%" } }))));

async function addToCart(product, quantity = 1, button) {
  const label = button?.textContent;
  if (button) { button.disabled = true; button.replaceChildren(h("span", { class: "spinner" })); }
  try {
    state.cart = remember(await api("/api/cart/items", { method: "POST", body: { product_id: product.id, quantity } }));
    paintNav(currentPath());
    toast(`Added “${product.name}” to your cart`);
    return true;
  } catch (e) {
    toast(e.status === 409 ? e.message[0].toUpperCase() + e.message.slice(1) : "We couldn't update your cart. Please try again.", "bad");
    return false;
  } finally { if (button) { button.disabled = false; button.replaceChildren(label); } }
}

function stockLabel(p) {
  if (!p.in_stock) return h("div", { class: "stock out" }, "Out of stock");
  return p.stock <= 20 ? h("div", { class: "stock low" }, `Only ${p.stock} left`) : h("div", { class: "stock ok" }, "In stock");
}

function productCard(p) {
  const heart = h("button", { class: `heart ${state.wishlist.has(p.id) ? "on" : ""}`, "aria-label": "Save to wishlist", onclick: (e) => {
    e.preventDefault();
    state.wishlist.has(p.id) ? state.wishlist.delete(p.id) : state.wishlist.add(p.id);
    saveWishlist(); heart.classList.toggle("on", state.wishlist.has(p.id)); paintNav(currentPath());
  } }, icon("heart", 18));
  const add = h("button", { class: "btn dark small", disabled: !p.in_stock, onclick: (e) => { e.preventDefault(); addToCart(p, 1, add); } }, "Add to cart");
  return h("article", { class: "card" },
    h("a", { href: `#/product/${p.id}`, class: "img", "aria-label": p.name }, productArt(p.art), p.discount ? h("span", { class: "off" }, `-${p.discount}%`) : null, !p.in_stock ? h("div", { class: "sold" }, "Currently unavailable") : null),
    heart,
    h("div", { class: "brand" }, p.brand),
    h("h3", {}, h("a", { href: `#/product/${p.id}` }, p.name)),
    h("div", { class: "rate" }, stars(p.rating), `${p.rating} (${p.reviews.toLocaleString("en-IE")})`),
    h("div", { class: "price" }, h("b", {}, money(p.price)), p.discount ? h("s", {}, money(p.list_price)) : null),
    stockLabel(p), add);
}

const productsProblem = (e, retry) => problem({
  title: e.offline ? "We can't reach ShopFlow right now" : "We couldn't load the products",
  body: e.offline ? "Check your connection and try again." : "Something went wrong on our side while loading this page. Please try again in a moment.", error: e, retry });

const emptyBlock = (title, hint, action) => h("div", { class: "empty" }, h("strong", {}, title), hint, action && h("div", { style: { marginTop: "14px" } }, action));

// ---------------------------------------------------------------- pages
function home() {
  const deals = h("div", {}), best = h("div", {});
  const load = async () => {
    clear(deals, loadingGrid(4)); clear(best, loadingGrid(4));
    try {
      const { items } = await api("/api/products", { params: { sort: "discount" } });
      clear(deals, h("div", { class: "grid" }, items.filter((p) => p.discount >= 20).slice(0, 4).map(productCard)));
      clear(best, h("div", { class: "grid" }, [...items].sort((a, b) => b.reviews - a.reviews).slice(0, 4).map(productCard)));
    } catch (e) { clear(deals, productsProblem(e, load)); clear(best); }
  };
  load();
  const tile = (c, art) => h("a", { class: "cat-tile", href: `#/shop?category=${c}` }, productArt(art, { size: 320 }), h("span", {}, c));
  return h("div", {},
    h("section", { class: "hero" },
      h("div", { class: "copy" }, h("div", { class: "eyebrow" }, "Autumn sale"), h("h1", {}, "Up to 30% off tech and everyday carry"),
        h("p", {}, "Headphones, backpacks, watches and more, with free delivery on orders over €50."), h("a", { class: "btn cta", href: "#/shop?deals=1&sort=discount" }, "Shop the deals")),
      h("div", { class: "art", "aria-hidden": "true" }, ["headphones", "backpack", "watch"].map((a) => h("div", {}, productArt(a, { size: 220 }))))),
    h("div", { class: "cat-tiles" }, tile("Electronics", "keyboard"), tile("Fashion", "jacket"), tile("Home", "lamp"), tile("Accessories", "wallet")),
    h("section", { class: "block" }, h("div", { class: "block-head" }, h("h2", {}, "Today's deals"), h("a", { href: "#/shop?deals=1&sort=discount" }, "See all deals")), deals),
    h("section", { class: "block" }, h("div", { class: "block-head" }, h("h2", {}, "Customer favourites")), best),
    h("div", { class: "trust" }, [["truck", "Free delivery", "On orders over €50"], ["refresh", "Easy returns", "30 days, no questions"], ["shield", "Secure checkout", "Your details stay private"]]
      .map(([i, t, s]) => h("div", {}, icon(i, 26), h("div", {}, h("b", {}, t), h("span", {}, s))))));
}

function shop({ params }) {
  const q = params.q ?? "", category = params.category ?? "", sort = params.sort ?? "featured", maxPrice = params.max ?? "", inStock = params.stock === "1";
  const set = (patch) => { const next = { ...params, ...patch }; for (const k of Object.keys(next)) if (next[k] === "" || next[k] == null) delete next[k]; go(`/shop?${new URLSearchParams(next)}`); };
  const results = h("div", {}), count = h("span", { class: "muted" });
  const filters = h("aside", { class: "filters", "aria-label": "Filters" },
    h("h4", {}, "Category"), h("a", { href: "#/shop", class: !category ? "on" : "" }, "All products"), CATEGORIES.map((c) => h("a", { href: `#/shop?category=${c}`, class: category === c ? "on" : "" }, c)),
    h("h4", {}, "Price"), [["Any price", ""], ["Under €25", "25"], ["Under €50", "50"], ["Under €100", "100"]].map(([t, v]) => h("label", {}, h("input", { type: "radio", name: "price", checked: maxPrice === v, onchange: () => set({ max: v }) }), t)),
    h("h4", {}, "Availability"), h("label", {}, h("input", { type: "checkbox", checked: inStock, onchange: (e) => set({ stock: e.target.checked ? "1" : "" }) }), "In stock only"));
  const toggle = h("button", { class: "btn small filter-toggle", onclick: () => filters.classList.toggle("open") }, icon("filter", 16), "Filters");
  const sorter = h("select", { "aria-label": "Sort by", onchange: (e) => set({ sort: e.target.value }) },
    [["featured", "Featured"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["rating", "Best rated"], ["discount", "Biggest discount"]].map(([v, t]) => h("option", { value: v, selected: sort === v }, t)));
  const load = async () => {
    clear(results, loadingGrid(8));
    const done = whenSlow(results, q ? "Search is taking longer than usual…" : "Still loading…");
    try {
      const data = await api("/api/products", { params: { q, category, sort: params.deals && sort === "featured" ? "discount" : sort, max_price: maxPrice, in_stock: inStock } });
      done();
      const items = params.deals ? data.items.filter((p) => p.discount) : data.items;
      count.textContent = `${items.length} result${items.length === 1 ? "" : "s"}`;
      clear(results, items.length ? h("div", { class: "grid" }, items.map(productCard))
        : emptyBlock(q ? `No results for “${q}”` : "No products match your filters", "Try a different search or clear your filters.", h("a", { class: "btn", href: "#/shop" }, "Clear filters")));
    } catch (e) { done(); count.textContent = ""; clear(results, productsProblem(e, load)); }
  };
  load();
  return h("div", {},
    h("div", { class: "page-title" }, h("h1", {}, q ? `Results for “${q}”` : params.deals ? "Deals" : category || "All products"), count),
    h("div", { class: "shop" }, filters, h("div", {}, h("div", { class: "sortbar" }, toggle, sorter), results)));
}

function wishlist() {
  const body = h("div", {}, loadingGrid(4));
  const load = async () => {
    try {
      const { items } = await api("/api/products");
      const saved = items.filter((p) => state.wishlist.has(p.id));
      clear(body, saved.length ? h("div", { class: "grid" }, saved.map(productCard))
        : emptyBlock("Your wishlist is empty", "Tap the heart on any product to save it for later.", h("a", { class: "btn", href: "#/shop" }, "Browse products")));
    } catch (e) { clear(body, productsProblem(e, load)); }
  };
  load();
  return h("div", {}, h("div", { class: "page-title" }, h("h1", {}, "Your wishlist")), body);
}

function productPage({ args }) {
  const id = Number(args[0]);
  const box = h("div", {}, h("div", { class: "pdp" }, h("div", { class: "skeleton", style: { aspectRatio: "1", borderRadius: "12px" } }),
    h("div", {}, [60, 40, 30, 50].map((w) => h("div", { class: "skeleton", style: { height: "22px", width: `${w}%`, margin: "14px 0" } })))));
  const load = async () => {
    try {
      const p = await api(`/api/products/${id}`);
      const main = h("div", { class: "mainimg" }, productArt(p.art, { size: 560 }));
      const views = [["Front", {}], ["Detail", { transform: "scale(1.7)", transformOrigin: "50% 45%" }], ["In context", { transform: "scale(.75) rotate(-6deg)" }]];
      const thumbs = views.map(([label, css], i) => {
        const t = h("button", { class: `thumb ${i === 0 ? "on" : ""}`, "aria-label": `${label} view`, onclick: () => {
          thumbs.forEach((x) => x.classList.remove("on")); t.classList.add("on");
          const art = productArt(p.art, { size: 560 }); Object.assign(art.style, css); clear(main, art);
        } }, productArt(p.art, { size: 76 }));
        return t;
      });
      const qty = h("select", { id: "qty", "aria-label": "Quantity" }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => h("option", { value: n }, n)));
      const add = h("button", { class: "btn cta", disabled: !p.in_stock, onclick: () => addToCart(p, Number(qty.value), add) }, icon("cart", 18), "Add to cart");
      const buy = h("button", { class: "btn dark", disabled: !p.in_stock, onclick: async () => { if (await addToCart(p, Number(qty.value), buy)) go("/checkout"); } }, "Buy now");
      clear(box, h("div", {},
        h("div", { class: "crumbs" }, h("a", { href: "#/" }, "Home"), "›", h("a", { href: `#/shop?category=${p.category}` }, p.category), "›", p.name),
        h("div", { class: "pdp" },
          h("div", { class: "gallery" }, h("div", { class: "thumbs" }, thumbs), main),
          h("div", {},
            h("div", { style: { color: "var(--muted)" } }, `by ${p.brand}`), h("h1", {}, p.name),
            h("div", { class: "rate" }, stars(p.rating, 16), `${p.rating} · ${p.reviews.toLocaleString("en-IE")} ratings`),
            h("div", { style: { margin: "14px 0 4px" } }, h("span", { class: "big" }, money(p.price)),
              p.discount ? [h("s", { style: { color: "var(--muted)", marginLeft: "10px" } }, money(p.list_price)), h("span", { class: "save" }, `Save ${p.discount}%`)] : null),
            h("div", { class: "buybox" }, stockLabel(p), h("div", { class: "row" }, h("label", { for: "qty" }, "Qty"), qty, add, buy),
              h("div", { class: "ship-note" }, "Free delivery on orders over €50 · arrives in 3 to 5 working days")),
            h("p", { style: { color: "#34435c" } }, p.description),
            h("h2", {}, "Highlights"), h("ul", { class: "facts" }, p.highlights.map((t) => h("li", {}, icon("check", 18), t))),
            h("h2", {}, "Delivery and returns"), h("p", { style: { color: "#34435c" } }, "Free 30-day returns. If something isn't right, send it back and we'll refund you in full."))),
        h("section", { class: "block", style: { marginTop: "44px" } }, h("div", { class: "block-head" }, h("h2", {}, "You might also like")), h("div", { class: "grid" }, p.related.map(productCard)))));
    } catch (e) {
      clear(box, e.status === 404 ? emptyBlock("We couldn't find that product", "", h("a", { class: "btn", href: "#/shop" }, "Browse all products")) : productsProblem(e, load));
    }
  };
  load();
  return box;
}

const stepper = (line, onChange) => h("div", { class: "qty" },
  h("button", { "aria-label": `Decrease quantity of ${line.product.name}`, disabled: line.quantity <= 1, onclick: () => onChange(line.quantity - 1) }, icon("minus", 14)),
  h("output", { "aria-label": "Quantity" }, line.quantity),
  h("button", { "aria-label": `Increase quantity of ${line.product.name}`, disabled: line.quantity >= 10, onclick: () => onChange(line.quantity + 1) }, icon("plus", 14)));

function cartPage() {
  const body = h("div", {}, h("div", { class: "skeleton", style: { height: "240px", borderRadius: "10px" } }));
  const paint = (cart) => {
    state.cart = remember(cart); paintNav(currentPath());
    if (!cart.lines.length) return clear(body, emptyBlock("Your cart is empty", "Browse our latest deals and add something you like.", h("a", { class: "btn cta", href: "#/shop" }, "Start shopping")));
    const change = async (fn) => { try { paint(await fn()); } catch { toast("We couldn't update your cart. Please try again.", "bad"); } };
    const left = Math.max(0, 50 - cart.subtotal);
    clear(body, h("div", { class: "cart" },
      h("div", { class: "lines" }, cart.lines.map((l) => h("div", { class: "line" },
        h("a", { href: `#/product/${l.product.id}`, class: "pic" }, productArt(l.product.art, { size: 96 })),
        h("div", {}, h("h3", {}, h("a", { href: `#/product/${l.product.id}` }, l.product.name)), h("div", { class: "sub" }, l.product.brand), stockLabel(l.product),
          h("button", { class: "btn link", style: { marginTop: "6px", fontSize: "13px" }, onclick: () => change(() => api(`/api/cart/items/${l.product.id}`, { method: "DELETE" })) }, "Remove")),
        stepper(l, (n) => change(() => api(`/api/cart/items/${l.product.id}`, { method: "PUT", body: { quantity: n } }))),
        h("div", { class: "total" }, money(l.line_total))))),
      h("aside", { class: "summary" }, h("h2", {}, "Order summary"),
        h("div", { class: "ship-bar" }, h("i", { style: { width: `${Math.min(100, (cart.subtotal / 50) * 100)}%` } })),
        h("div", { class: "ship-note" }, left > 0 ? `Add ${money(left)} more for free delivery` : "You've unlocked free delivery"),
        h("div", { class: "r" }, h("span", {}, `Subtotal (${cart.count} item${cart.count === 1 ? "" : "s"})`), h("span", {}, money(cart.subtotal))),
        h("div", { class: "r" }, h("span", {}, "Delivery"), h("span", {}, cart.shipping ? money(cart.shipping) : "Free")),
        h("div", { class: "r t" }, h("span", {}, "Total"), h("span", {}, money(cart.total))),
        h("a", { class: "btn cta block", href: "#/checkout" }, "Proceed to checkout"), h("a", { class: "btn block", href: "#/shop" }, "Continue shopping"))));
  };
  const load = async () => { try { paint(await loadCart()); } catch (e) { clear(body, problem({ title: "We couldn't load your cart", body: "Your items are safe. Please try again in a moment.", error: e, retry: load })); } };
  load();
  return h("div", {}, h("div", { class: "page-title" }, h("h1", {}, "Shopping cart")), body);
}

function checkoutProblem(e, retry) {
  if (e.offline) return problem({ title: "Connection problem", body: "We couldn't reach ShopFlow, so your order was not placed. Your cart is saved.", error: e, retry });
  if (e.status === 503) return problem({ title: "Checkout is temporarily unavailable", body: "We couldn't connect to our ordering system, so your order was not placed and you have not been charged. Your cart is saved. Please try again in a few minutes.", error: e, retry });
  if (e.status >= 500) return problem({ title: "We couldn't place your order", body: "Something went wrong on our side. You have not been charged and your cart is saved.", error: e, retry });
  return problem({ title: "Please check your order", body: e.message, error: e, soft: true });
}

const RULES = { email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, card: /^\d{13,19}$/, expiry: /^(0[1-9]|1[0-2])\/\d{2}$/, cvc: /^\d{3,4}$/ };

function checkoutPage() {
  const body = h("div", {}, h("div", { class: "skeleton", style: { height: "320px", borderRadius: "10px" } }));
  (async () => {
    let cart;
    try { cart = await loadCart(); } catch (e) { return clear(body, problem({ title: "We couldn't load your checkout", body: "Your cart is saved. Please try again in a moment.", error: e, retry: () => rerender() })); }
    state.cart = cart; paintNav(currentPath());
    if (!cart.lines.length) return clear(body, emptyBlock("There's nothing to check out", "", h("a", { class: "btn cta", href: "#/shop" }, "Start shopping")));
    const fields = {}, errors = {};
    const field = (name, label, props = {}, full = false) => {
      const input = h("input", { class: "input", name, autocomplete: props.autocomplete, inputmode: props.inputmode, placeholder: props.placeholder, maxlength: props.maxlength, type: props.type ?? "text" });
      const err = h("div", { class: "field-error", hidden: true });
      fields[name] = input; errors[name] = err;
      return h("label", { class: `field${full ? " full" : ""}` }, h("span", {}, label), input, err);
    };
    const invalid = (name, text) => { fields[name].setAttribute("aria-invalid", "true"); errors[name].hidden = false; errors[name].textContent = text; return false; };
    const result = h("div", {});
    const placeLabel = [icon("lock", 16), `Place order · ${money(cart.total)}`];
    const place = h("button", { class: "btn cta block", type: "submit", form: "checkout-form" }, placeLabel);
    const validate = () => {
      Object.values(fields).forEach((f) => f.removeAttribute("aria-invalid")); Object.values(errors).forEach((e) => { e.hidden = true; });
      const v = (n) => fields[n].value.trim(); let ok = true;
      if (!RULES.email.test(v("email"))) ok = invalid("email", "Enter a valid email address");
      if (v("name").length < 2) ok = invalid("name", "Enter your full name");
      if (v("address").length < 3) ok = invalid("address", "Enter your street address");
      if (v("city").length < 2) ok = invalid("city", "Enter your city");
      if (v("postcode").length < 3) ok = invalid("postcode", "Enter your postcode");
      if (!RULES.card.test(v("card").replace(/\s/g, ""))) ok = invalid("card", "Enter a valid card number");
      if (!RULES.expiry.test(v("expiry"))) ok = invalid("expiry", "Use MM/YY");
      if (!RULES.cvc.test(v("cvc"))) ok = invalid("cvc", "3 or 4 digits");
      return ok;
    };
    const form = h("form", { id: "checkout-form", novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(result);
      if (!validate()) return fields[Object.keys(errors).find((k) => !errors[k].hidden)]?.focus();
      place.disabled = true; clear(place, h("span", { class: "spinner" }), "Placing your order…");
      const done = whenSlow(result, "Still working on your order. Please don't close this page…", 2000);
      try {
        const order = await api("/api/checkout", { method: "POST", body: {
          name: fields.name.value.trim(), email: fields.email.value.trim(), address: fields.address.value.trim(), city: fields.city.value.trim(),
          postcode: fields.postcode.value.trim(), card_last4: fields.card.value.replace(/\D/g, "").slice(-4) } });
        done(); sessionStorage.setItem("order", JSON.stringify(order)); localStorage.removeItem(CART_KEY); await refreshCart(); go("/confirmation");
      } catch (err) {
        done(); place.disabled = false; clear(place, placeLabel);
        clear(result, checkoutProblem(err, () => form.requestSubmit()));
      }
    } },
      h("div", { class: "panel" }, h("h2", {}, h("i", {}, "1"), "Contact and delivery"), h("div", { class: "form-grid" },
        field("email", "Email", { type: "email", autocomplete: "email", placeholder: "you@example.com" }, true), field("name", "Full name", { autocomplete: "name" }, true), field("address", "Address", { autocomplete: "street-address" }, true),
        field("city", "City", { autocomplete: "address-level2" }), field("postcode", "Postcode", { autocomplete: "postal-code" }))),
      h("div", { class: "panel" }, h("h2", {}, h("i", {}, "2"), "Delivery method"), h("label", { style: { display: "flex", gap: "10px", alignItems: "center" } },
        h("input", { type: "radio", checked: true, name: "ship" }), h("span", {}, h("b", {}, cart.shipping ? `Standard · ${money(cart.shipping)}` : "Standard · Free"), h("div", { class: "hint" }, "Arrives in 3 to 5 working days")))),
      h("div", { class: "panel" }, h("h2", {}, h("i", {}, "3"), "Payment"), h("div", { class: "form-grid" },
        field("card", "Card number", { inputmode: "numeric", autocomplete: "cc-number", placeholder: "4242 4242 4242 4242", maxlength: 23 }, true),
        field("expiry", "Expiry", { autocomplete: "cc-exp", placeholder: "MM/YY", maxlength: 5 }), field("cvc", "CVC", { inputmode: "numeric", autocomplete: "cc-csc", placeholder: "123", maxlength: 4 })),
        h("div", { class: "hint", style: { marginTop: "10px" } }, "This is a simulated checkout. Card details are not stored or charged.")),
      result);
    clear(body, h("div", { class: "checkout" }, form,
      h("aside", { class: "summary" }, h("h2", {}, "Order summary"),
        cart.lines.map((l) => h("div", { class: "mini-line" }, h("div", { class: "pic" }, productArt(l.product.art, { size: 48 })), h("div", {}, l.product.name, h("div", { class: "hint" }, `Qty ${l.quantity}`)), money(l.line_total))),
        h("div", { class: "r" }, h("span", {}, "Subtotal"), h("span", {}, money(cart.subtotal))), h("div", { class: "r" }, h("span", {}, "Delivery"), h("span", {}, cart.shipping ? money(cart.shipping) : "Free")),
        h("div", { class: "r t" }, h("span", {}, "Total"), h("span", {}, money(cart.total))), place,
        h("div", { class: "secure" }, icon("shield", 14), "Secure checkout"))));
  })();
  return h("div", {}, h("div", { class: "crumbs" }, h("a", { href: "#/cart" }, "Cart"), "›", "Checkout"), h("div", { class: "page-title" }, h("h1", {}, "Checkout")), body);
}

function confirmation() {
  const order = JSON.parse(sessionStorage.getItem("order") || "null");
  if (!order) return emptyBlock("No recent order", "", h("a", { class: "btn cta", href: "#/shop" }, "Start shopping"));
  const row = (a, b) => h("div", { style: { display: "flex", justifyContent: "space-between" } }, h("span", {}, a), h("b", {}, b));
  return h("div", { class: "done" }, h("div", { class: "tick" }, icon("check", 32)), h("h1", {}, "Thank you, your order is confirmed"),
    h("p", { style: { color: "var(--muted)", marginTop: "6px" } }, `A confirmation has been sent to ${order.email}.`),
    h("div", { class: "box" }, row("Order number", order.order_id), row("Estimated delivery", `${order.eta_days} working days`),
      order.lines.map((l) => h("div", { class: "mini-line" }, h("div", { class: "pic" }, productArt(l.product.art, { size: 48 })), h("div", {}, l.product.name, h("div", { class: "hint" }, `Qty ${l.quantity}`)), money(l.line_total))),
      h("div", { style: { borderTop: "1px solid var(--line)", paddingTop: "10px" } }, row("Total paid", money(order.total)))),
    h("a", { class: "btn cta", href: "#/shop" }, "Continue shopping"));
}

rerender = router([["/", home], ["/shop", shop], ["/wishlist", wishlist], ["/product/(\\d+)", productPage], ["/cart", cartPage], ["/checkout", checkoutPage], ["/confirmation", confirmation]],
  view, (path) => { paintNav(path); refreshCart(); });
