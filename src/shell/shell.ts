/**
 * The app's saved home and category screen (src/shell/shell.template.html → public/shell.html).
 * It draws the shop from the catalogue the phone saved last time, asks /api/catalog/all for a fresh
 * one and redraws. The list is browseCatalog, the same function the category page uses, so search
 * (plurals, synonyms, typos), the order and the sorts are the shop's own.
 */
import { browseCatalog, filtersFrom, type Aisle, type BrowseFields, type BrowseFilters } from "../lib/catalog/browse";

type Variant = { id: string; label: string; pricePaise: number; mrpPaise: number; available: number; maxQuantity: number };
type Item = Omit<BrowseFields, "variants"> & { image?: string; variants: Variant[] };
type Catalogue = { at: number; items: Item[]; aisles: Aisle[]; synonyms: string[][] };

const KEY = "ags-shell-v1";
const STEP = 48; // cards drawn at a time
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

let data: Catalogue | null = null;
let filters: BrowseFilters = filtersFrom(new URLSearchParams(location.hash.slice(1)));
let shown: number = history.state?.shown ?? STEP;
let qty: Record<string, number> = {};
let touched = false; // a tap before the first basket read arrives wins over it

/** The same resizing as src/lib/image-loader.ts, for the hosts the shop's photos come from. */
function photo(src: string, w: number) {
  try {
    const u = new URL(src, location.origin);
    if (u.hostname === "images.unsplash.com") {
      u.searchParams.set("w", String(w));
      u.searchParams.set("q", "70");
      u.searchParams.set("auto", "format");
      return u.href;
    }
    if (u.hostname === "images.pexels.com") {
      u.searchParams.set("w", String(w));
      u.searchParams.set("auto", "compress");
      u.searchParams.set("cs", "tinysrgb");
      return u.href;
    }
    if (u.hostname === "res.cloudinary.com" && u.pathname.includes("/image/upload/")) {
      u.pathname = u.pathname.replace("/image/upload/", `/image/upload/f_auto,q_auto,w_${w}/`);
      return u.href;
    }
  } catch {
    // an address that isn't one: shown as it is
  }
  return src;
}

function card(item: Item) {
  const live = item.variants.filter((v) => v.available > 0);
  const best = (live.length ? live : item.variants).reduce((a, b) => (b.pricePaise < a.pricePaise ? b : a));
  const from = item.variants.length > 1 ? "from " : "";
  const price = `<span class="price">${from}${rupees(best.pricePaise)}${best.mrpPaise > best.pricePaise ? `<s>${rupees(best.mrpPaise)}</s>` : ""}</span>`;
  const img = item.image ? `<img src="${esc(photo(item.image, 320))}" alt="" loading="lazy" decoding="async" width="320" height="320" />` : "";
  let buy = "";
  if (live.length && item.variants.length === 1) {
    const v = live[0];
    const max = Math.min(v.maxQuantity || 99, v.available);
    const n = qty[v.id] || 0;
    buy = n
      ? `<div class="step"><button data-v="${v.id}" data-d="-1" aria-label="Remove one">−</button><span>${n}</span><button data-v="${v.id}" data-d="1" data-max="${max}" aria-label="Add one more">+</button></div>`
      : `<button data-v="${v.id}" data-d="1" data-max="${max}">Add</button>`;
  } else if (live.length) buy = `<a href="/products/${esc(item.slug)}">Choose</a>`;
  return `<div class="card"><a href="/products/${esc(item.slug)}" style="color:inherit;text-decoration:none;display:block"><div class="art">${img}</div><div class="body"><h2 class="name">${esc(item.name.en)}</h2>${price}${live.length ? "" : '<div class="out">Out of stock</div>'}</div></a><div class="body buy">${buy}</div></div>`;
}

function saveView() {
  const p = new URLSearchParams();
  if (filters.category) p.set("category", filters.category);
  if (filters.q) p.set("q", filters.q);
  if (filters.sort !== "featured") p.set("sort", filters.sort);
  // replace, not push: Back from here goes to the page before the shop screen
  history.replaceState({ shown }, "", p.size ? `#${p}` : location.pathname);
}

function summary() {
  let n = 0;
  let paise = 0;
  const price = new Map<string, number>();
  for (const item of data?.items ?? []) for (const v of item.variants) price.set(v.id, v.pricePaise);
  for (const [id, q] of Object.entries(qty)) {
    n += q;
    paise += q * (price.get(id) ?? 0);
  }
  $("count").textContent = String(n);
  $("count").hidden = !n;
  const bar = $("bar");
  bar.hidden = !n;
  bar.innerHTML = `<span>${n} ${n === 1 ? "item" : "items"} · ${rupees(paise)}</span><span>View basket →</span>`;
}

function draw() {
  if (!data) return;
  const chips = [{ slug: "", en: "All" }, ...data.aisles]
    .map((a) => `<button aria-pressed="${filters.category === a.slug}" data-shelf="${esc(a.slug)}">${esc(a.en)}</button>`)
    .join("");
  if ($("chips").innerHTML !== chips) $("chips").innerHTML = chips;
  const list = browseCatalog(data.items, filters, { aisles: data.aisles, synonyms: data.synonyms });
  let html = list.slice(0, shown).map(card).join("");
  if (list.length > shown) html += `<button id="more" style="grid-column:1/-1;min-height:48px;border:1px solid var(--line);border-radius:24px;background:#fff;font:inherit">Show more (${list.length - shown})</button>`;
  $("grid").innerHTML = html || '<p class="empty" style="grid-column:1/-1">Nothing found. Try another word.</p>';
  $<HTMLSelectElement>("sort").value = filters.sort;
  $<HTMLInputElement>("q").value !== filters.q && ($<HTMLInputElement>("q").value = filters.q);
  $("total").textContent = `${list.length} ${list.length === 1 ? "product" : "products"}`;
  summary();
}

const note = (text: string) => ($("note").textContent = text);
const view = (change: Partial<BrowseFilters>) => {
  filters = { ...filters, ...change };
  shown = STEP;
  saveView();
  draw();
};

function setQty(id: string, to: number, was: number) {
  touched = true;
  if (to) qty[id] = to;
  else delete qty[id];
  draw();
  fetch("/api/cart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId: id, quantity: to }) })
    .then((r) => {
      if (!r.ok) throw new Error();
    })
    .catch(() => {
      if (was) qty[id] = was;
      else delete qty[id];
      draw();
      note("Couldn’t update the basket. Check your connection.");
    });
}

// 1. the saved copy, drawn at once
try {
  data = JSON.parse(localStorage.getItem(KEY) ?? "null");
} catch {
  data = null;
}
if (data?.items) {
  draw();
  note("Showing what we saved last time. Updating…");
}
// 2. a fresh copy, then redraw; with no connection the saved one stays
fetch("/api/catalog/all", { cache: "no-cache" })
  .then((r) => {
    if (!r.ok) throw new Error();
    return r.json() as Promise<Catalogue>;
  })
  .then((fresh) => {
    data = fresh;
    try {
      localStorage.setItem(KEY, JSON.stringify(fresh));
    } catch {
      // storage full: the next visit simply starts without a saved copy
    }
    note("");
    draw();
  })
  .catch(() => note(data ? "No connection: showing what we saved last time." : "Can’t reach the shop. Check your connection."));
fetch("/api/cart", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null))
  .then((b: { quantities: Record<string, number> } | null) => {
    if (b && !touched) {
      qty = b.quantities;
      draw();
    }
  })
  .catch(() => {});

$("chips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (b) view({ category: b.getAttribute("data-shelf") ?? "" });
});
$("sort").addEventListener("change", (e) => view({ sort: (e.target as HTMLSelectElement).value as BrowseFilters["sort"] }));
$("q").addEventListener("input", (e) => view({ q: (e.target as HTMLInputElement).value.slice(0, 100) }));
$("grid").addEventListener("click", (e) => {
  if ((e.target as HTMLElement).id === "more") {
    shown += STEP;
    saveView();
    draw();
    return;
  }
  const b = (e.target as HTMLElement).closest("button[data-v]");
  if (!b) return;
  const id = b.getAttribute("data-v")!;
  const was = qty[id] || 0;
  const to = was + Number(b.getAttribute("data-d"));
  if (to > (Number(b.getAttribute("data-max")) || 99)) return note("That’s all we have of this one.");
  setQty(id, Math.max(0, to), was);
});
