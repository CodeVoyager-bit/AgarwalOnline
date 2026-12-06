# Performance audit — Agarwal Online

Audit date: 2 December 2026. Read-only: no code, index, database or infrastructure was changed.
Code audited: local `dev` = `fork/dev` = `upstream/dev` at `3e61ae9`. **The live site runs `upstream/main` at `f31db38`**, one commit behind (it lacks `3e61ae9`, the database-traffic fix described below).

**Revision 2 (2 Dec 2026, afternoon) — read this first.** After the first audit, three things changed or were checked:

1. **Branches moved.** `fork/dev` and `upstream/dev` are now at `e9d4def`. On top of `3e61ae9` they carry the unrelated `06506f7` (hearts, kit checkout, child names) and `e9d4def`, which already does F1: the layout's menu, Offers link and shelf photos no longer read stock (`catalogueFor`, `queries.ts`), and stock is shown up to 30 s old while one refresh runs behind the page (`shared(key, load, 5, 30)`). **None of it is on `main`; live is still `f31db38`.** F1 below is therefore "fixed on dev, not live"; its remaining gaps are listed in IMPLEMENTATION_PLAN.md P1-1.
2. **`3e61ae9` was reviewed** and is ready to ship on its own branch (IMPLEMENTATION_PLAN.md, "Review of `3e61ae9`"). Its logs can't yet tell all stall causes apart; P0-2 adds what is missing.
3. **Cause of the 14–15 s stalls is still undetermined.** F2 (Atlas transfer limit) and F3's dead-connection theory are both consistent with the evidence; neither is confirmed. Wording below that reads as settled ("root cause", "the fix") should be read as "most likely". P0-3 in the plan lists which log or chart result proves which cause.

Also verified in revision 2: checkout is authoritative for everything the cached catalogue could get wrong. Inside the order transaction it re-reads the pack and product (`commerce/service.ts:162-166`), reserves stock with a conditional `$expr` update (`:177-184`), and picks the coupon with a fresh `Promotion.find(...).session(session)` (`promotions/service.ts:92-109`). The coupon claim itself is conditional on `redemptionCount < globalLimit` (`commerce/service.ts:330-345`). So a stale shelf can show an old price or availability, but cannot sell below price, oversell, or over-redeem a coupon; the cached `live-offers` list only feeds banners.

Atlas **Flex** (checked on mongodb.com docs today): $8–$30 a month, hourly billed; 100 ops/s in the base price rising to 500 ops/s; unlimited data transfer; 5 GB storage; still 500 connections. This removes the weekly transfer cap that the 1 Dec chart suggests M0 exceeded, so I now recommend it (IMPLEMENTATION_PLAN.md P0-4), without treating it as a fix for the wasteful re-reads.

Companion files: [OPTIMIZATION_CHECKLIST.md](OPTIMIZATION_CHECKLIST.md), [DATABASE_OPTIMIZATION.md](DATABASE_OPTIMIZATION.md), [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

Legend: **Measured** = timed today against the live site (guest GETs only, no writes, < 120 requests in all). **Prior** = measured by an earlier session on a stated date. **Code** = read from the source. **Suspected** = consistent with the evidence, not proven.

---

## 1. Executive summary

The slowness is not a framework or architecture problem. It comes from **how often the app re-reads its whole catalogue and stock from the free MongoDB Atlas cluster (M0)**, and from **every page waiting for that read**.

1. **Measured, reproducible today:** almost every page's time to first byte grows from **~0.3 s to ~1.1 s** whenever the server's 5-second copy of the stock is out of date — which, at the shop's traffic, is most page views. It happens even on `/p/team`, a page that shows no stock, because the **root layout waits for the stock** before it sends anything (§4, F1).
2. **Measured today:** 2 of the first 4 live requests took **14.5 s and 14.9 s** to first byte (home and `/api/catalog/all`). Earlier sessions saw the same: 16 of 203 loads at 5.6–15.4 s (1 Dec), 9 of 423 at 10–30 s (1 Dec).
3. **Prior + code, strongly suspected root cause:** Atlas reported ~19 GB/week sent by the cluster against the free tier's 10 GB per 7 days, after which Atlas throttles the cluster's network. The code re-reads the full product list (**~0.93 MB uncompressed**, measured 1 Dec) at least once a minute and the **full inventory (896 packs on sale) every 5 seconds** per busy server copy, and empties all cached copies on routine writes such as an offer being used at checkout. One continuously busy server copy alone would move roughly 2–3 GB a day — the same order as the 19 GB/week Atlas showed. A ~80–100 KB stock read taking ~0.8 s and a ~1 MB catalogue read taking ~14 s both fit a throttled link (§4, F2–F3).
4. **The fix is mostly already half-built.** `3e61ae9` (on `dev`, not live) compresses database traffic ~5× (measured 933 KB → 176 KB per catalogue read), stops reusing connections that died while a Vercel copy slept, and logs slow database commands. Shipping it is the first step. The next two are small code changes: stop the layout waiting for stock, and stop re-reading data that hasn't changed.

**Recommendation: keep the current stack (Next.js 16 on Vercel Pro in Mumbai, MongoDB Atlas in Mumbai, Cloudinary).** No Redis, no separate backend, no PostgreSQL migration: none of them addresses the measured bottleneck, and each adds cost and risk (§8). Upgrade Atlas only if, after the P0/P1 fixes, the Network chart still runs near 10 GB/week or real traffic approaches ~100 concurrently active **signed-in** shoppers (M0's 100 operations/second ceiling; §7).

Expected result of P0 + P1 (estimates, to be verified by the before/after probe in PERFORMANCE_BASELINE.md): typical warm page TTFB from ~1.1 s to ~0.3 s; 14 s stalls gone or rare; Atlas data sent reduced by well over 90%.

---

## 2. Actual architecture (from the repository)

| Part | What is really there | Evidence |
|---|---|---|
| Framework | Next.js `^16.3.4`, React `^19.3.0`, **App Router** only, Turbopack chunks on live | `package.json`, `src/app/**`, live chunk names `/_next/static/immutable/chunks/turbopack-*.js` |
| Rendering | Every shop page is dynamic (`force-dynamic` on home, catalogue, product; the root layout reads cookies/headers on every page). No ISR, no `use cache`, no `unstable_cache` | `src/app/page.tsx:33`, `src/app/catalog/page.tsx:10`, `src/app/products/[slug]/page.tsx:33`, `src/app/layout.tsx:76-91` |
| Server logic | Server components + **server actions** (`src/lib/**/actions.ts`, basket, checkout, staff edits) + 21 route handlers under `src/app/api/**` | `src/app/api/**/route.ts` |
| Middleware / proxy | None (no `src/middleware.ts` or `src/proxy.ts`) | file listing |
| Database | MongoDB Atlas via **Mongoose `^9.9.5`** on the **MongoDB driver `~7.5.0`**; one `MongoClient` shared by Mongoose and better-auth | `src/lib/db/connect.ts:62-99`, `src/lib/auth/better-auth.ts:32-49` |
| Atlas tier/region | **M0 (free)**, AWS **ap-south-1 (Mumbai)** — from earlier sessions' Atlas screenshots and code comments, **not verifiable from code** | `connect.ts:77-90` comments; notes from 2026-10-11 / 12-01 |
| Auth | better-auth `^1.7.4` with the Mongo adapter, DB sessions (30 days), DB rate limits for its own routes | `src/lib/auth/better-auth.ts:121-151` |
| Server cache | In-process memory cache `shared()` (60 s, served stale up to 5 min while refreshing; stock 5 s, never stale), emptied by Mongoose write hooks on 9 schemas; React `cache()` per request | `src/lib/db/shop-cache.ts`, `src/lib/catalog/queries.ts:110-153` |
| CDN cache | Only `/api/catalog/all` (`s-maxage=30, stale-while-revalidate=60`, confirmed `x-vercel-cache: HIT`) and static files | `src/app/api/catalog/all/route.ts:42` |
| Images | Cloudinary uploads; `next/image` with a custom loader that adds `f_auto,q_auto,w_<n>` (no Vercel image optimisation) | `next.config.ts:10`, `src/lib/image-loader.ts`, `src/lib/evidence/service.ts:113-139` |
| Hosting | Vercel (**Pro**, per the user's screenshot 1 Dec), region **bom1** (Mumbai), Fluid compute (per earlier sessions), Node 22 (`.nvmrc`) | `vercel.json:3-5`, live header `x-vercel-id: bom1::bom1::…` |
| Scheduled jobs | 27 Vercel crons: 3 daily jobs + `stock-report-00…23` hourly (low-stock email once a day, back-in-stock, basket reminders) | `vercel.json`, `src/app/api/cron/[job]/route.ts` |
| Other services | Hostinger SMTP (nodemailer), MiniMoth SMS, Razorpay (switched off unless `ONLINE_PAYMENTS=on`), Google Analytics (lazy), Web Push, serverless Chromium for bill PDFs | `src/lib/email`, `src/lib/payments`, `src/components/analytics.tsx`, `next.config.ts:22-25` |
| Client state | React context only (`BasketProvider`, `StaffCountsProvider`); no SWR/TanStack Query/Redux | `src/components/basket.tsx`, `src/components/staff-counts.tsx` |
| Polling | staff: only the opt-in new-order sound checks every 20 s (60 s counts and 2-min dashboard refresh removed 2026-12-02; a page change or reload fetches); shop: none (catalogue reloads when the tab returns) | `src/components/order-alerts.tsx:12`, `staff-counts.tsx:49`, `refresh-on-focus.tsx` |

### Request flow

```mermaid
flowchart LR
  subgraph Phone["Shopper's phone / staff browser"]
    B[Browser<br/>React 19 client components<br/>BasketProvider, CatalogBrowser]
  end
  subgraph Vercel["Vercel bom1 (Mumbai) — Fluid compute"]
    CDN[(Edge CDN<br/>static files,<br/>/api/catalog/all 30 s)]
    subgraph Copy["Each server copy (Node 22)"]
      L[Root layout<br/>awaits user, shelves,<br/>offers, settings, basket]
      P[Pages / server actions /<br/>route handlers]
      SC[(shop-cache in memory<br/>shelf 60 s + stale 5 min<br/>stock 5 s, never stale)]
      MC[One MongoClient<br/>pool max 5, zlib on dev]
    end
    CRON[Vercel Cron<br/>27 schedules]
  end
  subgraph Atlas["MongoDB Atlas M0 — AWS ap-south-1"]
    DB[(agarwal database<br/>52 Mongoose models +<br/>better-auth collections)]
  end
  CL[(Cloudinary<br/>f_auto,q_auto,w_)]
  EXT[SMTP · SMS · Razorpay · GA · Web Push]

  B -- HTML / RSC / actions --> CDN --> L --> P
  B -- photos --> CL
  L --> SC
  P --> SC
  SC -- miss / expiry --> MC
  P -- per-user reads, writes --> MC
  MC -- TLS, ≤ 10 GB out per 7 days on M0 --> DB
  CRON --> P
  P --> EXT
```

### Architectural problems that worsen with data and traffic

- **All shop data is held as "whole collection" copies per server copy** (`queries.ts:113-130`). That is a good design for 600 products and a single server, but its cost on the network grows with *catalogue size × number of live server copies × refresh rate*, and the free tier caps the network per week. The catalogue grew from 44 products (14 Oct) to 599 on sale today.
- **The root layout is the critical path for every page** (`layout.tsx:76-91`): nothing is sent until the user, shelves, offers, settings and basket have all been read. Whatever the slowest of those is (today: the stock re-read) is added to every page.
- **Cache invalidation is all-or-nothing and per server copy** (`shop-cache.ts:81-105`): any write to any of 9 collections empties every cached entry on that copy, so the next visitor triggers full re-reads.

---

## 3. Confirmed vs suspected bottlenecks

| # | Bottleneck | Status | Severity |
|---|---|---|---|
| F1 | Every page waits for a full stock re-read when the 5 s copy is stale (+0.7–1.0 s TTFB) | **Measured** today, reproducible | Critical |
| F2 | Atlas data transfer above M0's weekly limit → network throttling | Prior (Atlas chart ~19 GB/week) + code arithmetic; throttling itself **suspected** | Critical |
| F3 | Intermittent 14–15 s page stalls | **Measured** today (2 of 4) and prior; cause **suspected** (F2 and/or dead pooled connections) | Critical |
| F4 | Global cache wipe on routine writes (offer used at checkout, settings) + 2 s window of un-deduplicated re-reads | Code | High |
| F5 | Root layout blocks the whole page on all its reads; basket read runs after them, not beside them | Code | Medium |
| F6 | Rate limiting writes to Atlas on every call, incl. search suggestions and staff polling | Code | Medium |
| F7 | Staff dashboard reads 50 full order documents and ~15 counts per load, refreshed every 2 min; orders lack status/date indexes | Code; index use **unverified** (needs `explain`) | Medium |
| F8 | HTML weight: 16 `srcset` widths per image (`/catalog` 359 KB raw HTML, ~200 KB of it image candidates) | **Measured** | Medium |
| F9 | One 234 KB (45 KB gzip) render-blocking stylesheet on every page, staff styles included | **Measured** | Medium |
| F10 | 231 KB gzip / 726 KB raw JavaScript on `/catalog` | **Measured**; which modules dominate is **unverified** | Medium |
| F11 | Signed-in pages read the user twice (better-auth join, then `User.findOne`) | Code | Low |
| F12 | "Popular" aggregation unwinds 180 days of orders per server copy per minute, no date index | Code | Low now, grows |
| F13 | `/api/catalog/all` is 87 KB gzip / 442 KB raw (comment says ~20 KB) | **Measured** | Low |

---

## 4. Findings in detail

### F1 — Every page waits for the 5-second stock re-read (Critical, measured)

- **Where:** `src/app/layout.tsx:76-84` awaits `catalogCategories()` and `anyOnOffer()`; `src/lib/catalog/queries.ts:294` (`stocked`), `:299-302` (`catalogCategories`), `:335-340` (`anyOnOffer`), `:159-164` (`shelfPhotos`) all call `shelfFor()`, which at `:112-131` waits for **both** the product shelf and `shared("stock", () => InventoryItem.find({}).select("variantId onHand reserved").lean(), 5)`. `src/lib/db/shop-cache.ts:45` serves a stale copy only when `seconds >= SECONDS`, so stock (5 s) is **never** served stale: the page waits.
- **Existing implementation:** stock is kept 5 s per server copy; after that the next request re-reads all ~900 inventory rows before the layout can render, even when the page shows no stock.
- **Status (revision 2):** was Incorrectly implemented on live. **Fixed in `e9d4def` on `dev`, not yet live.** Remaining gaps: stale/fresh windows hard-coded, the layout's basket still goes through the stock-reading shelf, and the 2 s post-write window still starts a new read per request.
- **Evidence (measured today):** home page with 8 s gaps: 1.07–1.32 s (6/6); with 2 s gaps it alternates 1.06–1.20 s / 0.29–0.40 s exactly as a 5 s expiry predicts. `/p/team` (no stock on the page): 0.99–1.11 s at 8 s gaps (4/4), 0.29–0.33 s right after another request. `/robots.txt` (no database): 0.24 s. Full data in PERFORMANCE_BASELINE.md.
- **Why it hurts:** at the shop's traffic most visitors arrive more than 5 s after the previous one on the same server copy, so most page views pay it. On a phone it is added before anything can paint.
- **Recommended:** (1) give the layout's helpers a stock-free view of the shelf (products, packs, categories are already cached 60 s); (2) serve stock stale-while-refreshing (e.g. show a copy up to 30 s old while one background read refreshes it), so no page waits for stock after the first; (3) later, read only rows changed since the last read (`updatedAt` — the schema has timestamps, `models.ts:5`). Checkout does not depend on this copy: it reserves stock with a conditional `$expr` update inside the order transaction (`src/lib/commerce/service.ts:177-184`), so a few seconds of staler display stock cannot oversell.
- **Expected impact:** −0.7 to −1.0 s TTFB on most page views; far fewer inventory reads.
- **Complexity:** Low (1) / Low–Medium (2) / Medium (3).
- **Risks:** a product card may show "in stock" a few seconds longer after the last unit sells; checkout already refuses it with a clear message. Keep stock fresh on the basket/checkout pages (read it directly there).
- **Immediate:** Yes (P0).

### F2 — Atlas data transfer over the free tier's weekly limit (Critical; prior evidence + code, throttling suspected)

- **Where:** `src/lib/catalog/queries.ts:113-130` (full `Product.find(...).lean()` with every field, all active `ProductVariant`s, a review aggregation and providers; plus the 5 s inventory read); `src/lib/db/shop-cache.ts:18-19` (60 s life, 5 min stale), `:81-85` (wipe on write); `src/lib/db/connect.ts:90` (zlib, on `dev` only).
- **Existing implementation:** each server copy re-reads the product shelf (measured 1 Dec: ~933 KB uncompressed per read) at most once a minute while it is being visited, and the inventory every 5 s. Every copy does this independently. On live (`f31db38`) there is **no wire compression**.
- **Status:** Partially optimized (in-memory cache and stale-while-refresh exist; compression is only on `dev`; no change detection).
- **Evidence:** Atlas Network chart (user's screenshot, 1 Dec): ~31 KB/s average out ≈ **19 GB/week**, vs **10 GB per 7 days** allowed on M0, after which Atlas throttles the cluster's network. Arithmetic for **one** continuously visited server copy: shelf 60 × 0.93 MB ≈ 56 MB/h + stock 720 × ~0.08–0.1 MB ≈ 58–72 MB/h → **~2.7–3.1 GB/day**. Live data today: 599 products and 896 packs on sale (`/api/catalog/all`).
- **Why it hurts:** once throttled, *every* database read is slow, not just the big ones. Today's ~0.8 s for a ~80–100 KB stock read and ~14 s for pages that need the ~1 MB shelf both match a link running at roughly 70–120 KB/s; a healthy Mumbai-to-Mumbai read of that size takes tens of milliseconds. **This is an inference** — confirm on the Atlas Network chart (see DATABASE_OPTIMIZATION.md §5).
- **Recommended:** (1) ship `3e61ae9` (zlib, ~5× less); (2) **change detection** for the shelf: keep a tiny "catalogue version" note that the existing write hooks bump, check it once a minute (~200 bytes), and re-read the shelf only when it changed; (3) stock: stale-while-refresh and/or delta reads (F1); (4) scoped invalidation (F4).
- **Expected impact:** catalogue-related transfer from GBs/day to MBs/day (estimate: > 90% less); should bring the cluster well under 10 GB/week.
- **Complexity:** Low (1, already written) / Medium (2–4).
- **Risks:** (2) a write made outside Mongoose (raw `collection.*` call or Atlas UI edit) would not bump the version; keep a long safety expiry (e.g. 10–15 min) so such edits still appear.
- **Immediate:** Yes (P0 for 1, P1 for 2–4).

### F3 — Intermittent 14–15 s stalls (Critical; measured, cause suspected)

- **Where:** `src/lib/db/connect.ts:76` (`socketTimeoutMS: 15_000`, `waitQueueTimeoutMS: 10_000` on Vercel), `:82-87` (live: `maxIdleTimeMS` 60 s, no `attachDatabasePool`; dev: 5 s + `attachDatabasePool`).
- **Evidence:** today 14.45 s (`/`) and 14.95 s (`/api/catalog/all`, a CDN miss) to first byte within the first 4 requests, then 0.2–1.4 s for the next 24 + 30. Prior: 16 of 203 at 5.6–15.4 s; 9 of 423 at 10–30 s; static files and `robots.txt` never stall.
- **Two candidate causes, not yet separated:** (a) a ~1 MB shelf read on a throttled link (F2); (b) a pooled connection that died while the Vercel copy was suspended, waited out until the 15 s socket timeout and retried. `3e61ae9` addresses (b) and shrinks (a) by ~5×, and adds `db.slow` / `db.failed` / `db.slow-connection` / `db.no-connection` log lines that tell them apart.
- **Status:** Partially optimized (fix written, not live).
- **Recommended:** merge `dev` → `main`; re-probe; search Vercel logs for `db.`; then P1 work from F2.
- **Immediate:** Yes.

### F4 — Global cache wipe on routine writes (High, code)

- **Where:** `src/lib/db/shop-cache.ts:81-105` (`changed()` clears **all** entries and distrusts reads for 2 s); hooks on Category, Product, ProductVariant, ServiceArea (`models.ts:241`), SearchSynonym (`:270`), SystemSetting (`commerce/models.ts:291`), Promotion (`promotions/models.ts:47`), Provider, ProductReview. Routine writers: **every checkout that uses an offer** (`commerce/service.ts:337` `Promotion.updateOne … $inc: { redemptionCount: 1 }`), cancellations returning an offer (`promotions/service.ts:305`), the low-stock job (`inventory/low-stock.ts:121`), review submissions (`reviews/service.ts:28`).
- **Why it hurts:** one welcome-code order empties the shelf, settings and offers on that copy; the next visitor re-reads ~1 MB. During the 2 s distrust window `shared()` starts a **new** read for every request (an entry made before `changedAt` is never trusted, `shop-cache.ts:35`), so a burst right after a write multiplies the reads.
- **Status:** Incorrectly implemented (scope too wide).
- **Recommended:** clear by key prefix per schema (Promotion → `live-offers`; SystemSetting → `shop-settings-*`, `delivery-rules`, `tax-profile`; Product/Variant/Category → `shelf:*`, `categories`; Review → `shelf:*`), and let concurrent requests in the 2 s window share one read.
- **Impact:** fewer full re-reads after orders; Medium transfer saving. **Complexity:** Low–Medium. **Risk:** missing a dependency would show stale data for ≤ 60 s; cover with the existing cache tests. **Immediate:** P1.

### F5 — The layout blocks the page on all its reads (Medium, code)

- **Where:** `src/app/layout.tsx:76-91`. `storedBasket(user?.id)` (`:91`) starts only after the `Promise.all` finishes, adding one sequential database round trip for signed-in shoppers and guests with a basket cookie.
- **Status:** Partially optimized (reads are parallel; nothing streams).
- **Recommended:** after F1, start the basket read as soon as `currentUser()` resolves (chain it inside the `Promise.all`). Moving header data behind `<Suspense>` would let the shell stream first, but changes how the header appears while loading; only worth it if F1/F2 leave TTFB above target.
- **Impact:** −1 round trip (tens of ms healthy). **Complexity:** Low. **Risk:** Low. **Immediate:** P2.

### F6 — Database-backed rate limiting on hot paths (Medium, code)

- **Where:** `src/lib/auth/rate-limit.ts:11` (`findOneAndUpdate … upsert` per call); 27 call sites, including `src/app/api/catalog/suggestions/route.ts:13` (header search, fires 100 ms after typing stops, `smart-search.tsx:136-149`), `api/staff/new-orders/route.ts:30` (every 20 s per staff tab), `api/staff/counts/route.ts:16`.
- **Why it hurts:** each call is an Atlas write + round trip; with 100 people typing it is a large share of M0's 100 operations/second.
- **Status:** Partially optimized (debounce + abort exist).
- **Recommended:** keep the database limiter for OTP, sign-in, payment and export; use a small per-copy in-memory limiter for suggestions and staff polling (abuse there costs only CPU, which Vercel bills, not data integrity).
- **Impact:** −1 database write per suggestion/poll. **Complexity:** Low. **Risk:** limits become per server copy (looser) on those endpoints only. **Immediate:** P1.

### F7 — Staff dashboard and polling (Medium, code; index use unverified)

- **Where:** `src/app/admin/page.tsx:88-111`: `Order.find(...).sort({createdAt:-1}).limit(50)` with **no projection and no `lean()`** (full order documents with item arrays, addresses, bills), up to 9 `countDocuments`, 2 aggregations, a 3-`$lookup` inventory pipeline, plus `loadQueues`; `<RefreshOnFocus />` (`:204`) re-runs it every 2 min and on every tab focus. `components/order-alerts.tsx:12` polls new orders every 20 s **even in a background tab** (by design, to notify); `staff-counts.tsx:49` every 60 s (~13 counts, `work-queues.ts:269-306`). Orders have no index on `orderStatus`, `fulfilmentStatus`, `deliveryStatus` or `createdAt` alone (`commerce/models.ts:224-235`), and `LOW_STOCK` is an `$expr` (`inventory/low-stock.ts:15`), so those counts scan.
- **Why it matters:** fine at today's order volume (collection scans of a few hundred orders are cheap and return only a number), but each dashboard load sends ~50 full orders over the capped network, and scan cost grows with every order.
- **Status:** Partially optimized.
- **Recommended:** `.select()` only the columns the table shows + `.lean()`; add `{ orderStatus: 1, createdAt: -1 }` and `{ createdAt: -1 }` on orders **after** checking with `explain` (DATABASE_OPTIMIZATION.md §3); leave the 20 s poll (it is the shop's order bell) but it can skip `rateLimit` (F6).
- **Impact:** smaller staff pages; scans stop growing. **Complexity:** Low. **Risk:** forgetting a displayed field (type-check + the staff e2e spec catch it). **Immediate:** P1.

### F8 — Image `srcset` bloats every product list (Medium, measured)

- **Where:** `next.config.ts:10` (custom loader, default `deviceSizes`/`imageSizes`), product cards via `next/image` with `fill`.
- **Evidence:** each image carries 16 candidate URLs (32 → 3840 px) — even 56 px thumbnails; `/catalog` HTML is 359 KB raw (37 KB gzip), home 373 KB raw, of which ~36 KB (home) to ~200 KB (catalogue) is `srcset` text. Images themselves are well optimized: 74 of 80 images on `/catalog` are Cloudinary URLs with `f_auto,q_auto,w_<n>`, lazy-loaded.
- **Status:** Partially optimized.
- **Recommended:** set `images.deviceSizes` / `images.imageSizes` to the widths the layouts use (e.g. `[384, 640, 828, 1080]` and `[64, 128, 256]`).
- **Impact:** −30–50% raw HTML on product lists → less parsing on low-end phones. **Complexity:** Low. **Risk:** slightly less sharp images on very large screens; check the gallery at desktop width. **Immediate:** P2.

### F9 — One 234 KB render-blocking stylesheet for every page (Medium, measured)

- **Where:** `src/app/layout.tsx:3-7` imports `globals.css` (289 KB source), `playful.css`, `studio.css`, `shop.css`, `staff.css` for every visitor.
- **Evidence:** live `/catalog` loads a 234 KB (45 KB gzip) CSS chunk; first paint waits for it. Prior (17 Nov, throttled 4G phone): first paint 3.4 s, main CSS done at 2.8 s.
- **Status:** Not implemented (no split, no unused-rule audit).
- **Recommended:** measure unused CSS with Chrome Coverage on the main shop pages; delete dead rules from older looks; move `staff.css` to the staff layouts.
- **Impact:** faster first paint on phones (est. a few hundred ms on slow 4G). **Complexity:** Medium. **Risk:** visual regressions — the layout spec's screenshots (`SHOT_DIR`) at both widths are the check. **Immediate:** P2.

### F10 — JavaScript weight (Medium, measured; breakdown unverified)

- **Evidence:** `/catalog` loads 13 chunks: 726 KB raw / 231 KB gzip (largest 234 KB raw / 74 KB gzip). 86 client components in `src/`.
- **Status:** Requires runtime verification (bundle analysis needs a production build, not run in this read-only audit).
- **Recommended:** run Next's bundle analysis on a production build; look first at what the shop pages pull from staff-only components (`chat-panel`, `staff-finder`, `order-alerts`) and `lucide-react` usage.
- **Complexity:** Medium. **Immediate:** P2.

### F11 — Signed-in pages read the user twice (Low, code)

- **Where:** `src/lib/auth/session.ts:12-25`: `sessionUserId()` → better-auth `getSession` (session + user via join, `better-auth.ts:151`), then `User.findOne({ _id, active: true })` again (full document, no projection).
- **Recommended:** project the second read to `name phone email roles` (or reuse better-auth's user if it carries `roles`/`active`). **Impact:** −1 read or smaller read per signed-in page. **Complexity:** Low. **Immediate:** P2.

### F12 — "Popular" aggregation over 180 days of orders (Low now, grows)

- **Where:** `src/lib/catalog/related.ts:11` (`SALES_DAYS = 180`), `:37-46` (`$match createdAt` + `$unwind items` + `$group`), cached 60 s per copy via `shared("units-sold")`.
- **Recommended:** `{ createdAt: -1 }` index (shared with F7) and a 10–30 min cache life for this one key. **Complexity:** Low. **Immediate:** P2.

### F13 — Whole-catalogue JSON for the phone (Low, measured)

- **Where:** `src/app/api/catalog/all/route.ts`. Measured 87 KB gzip / 442 KB raw for 599 products (the comment at `:8` says ~20 KB). CDN caching works (`x-vercel-cache: HIT`).
- **Recommended:** none urgent; revisit past ~1,500 products (per-shelf pages or shorter keys).

---

## 5. What is already done well (keep)

- One `MongoClient` per process on `globalThis`, shared by Mongoose and better-auth; pending connection promise cached and reset on failure (`connect.ts:62-150`).
- Model recompilation guarded (`mongoose.models.X || mongoose.model(...)` everywhere).
- Index builds moved off server start to once per deployment (`connect.ts:18-22`, `:123-131`, `indexes.ts`); better-auth collections indexed (`connect.ts:106-116`).
- Pool sized for M0's 500-connection cap (`maxPoolSize: 5`, `connect.ts:80`) after a measured outage; finite timeouts on Vercel.
- Connection opened at server start (`src/instrumentation.ts`).
- Shop data cached in memory with stale-while-refresh; per-request `cache()`; parallel `Promise.all` reads.
- App region `bom1` beside Atlas ap-south-1.
- Cloudinary `f_auto,q_auto,w_` resizing without paid image optimisation; lazy images; product gallery photo `fetchPriority="high"`; GA `lazyOnload`; search debounced with request cancellation; catalogue filtered on the phone.
- Checkout reserves stock atomically (`commerce/service.ts:177-184`).
- No database work in middleware; no Edge runtime touching MongoDB.

---

## 6. Things that explain "slower and slower since launch"

1. Catalogue size: 44 products (14 Oct) → 379 → 567 → 599 on sale today; each full re-read grew with it (F2).
2. More visitors → server copies stay warm longer → more full re-reads per day → weekly transfer passed 10 GB → throttling makes *all* reads slow (F2, suspected).
3. Order and offer activity → whole-cache wipes (F4).
4. Orders accumulate → unindexed staff counts and the "popular" aggregation scan more (F7, F12) — small today.
Not found: connection leaks, unbounded caches (the shop cache caps at 2,000 entries, `shop-cache.ts:58`), timers without cleanup (all intervals reviewed have cleanup), retry storms.

---

## 7. Is the free Atlas tier enough?

- **Data transfer (10 GB / 7 days):** not today (~19 GB/week). After P0/P1, expected yes for current traffic — **verify on the Network chart one week after shipping**.
- **Operations (100/s):** guest pages need 0–3 database operations; a signed-in page ~13 (prior measurement, 24 Oct, local production copy). 100 *concurrently active signed-in* shoppers each loading a page every ~10 s ≈ 10 pages/s ≈ 130 ops/s — **above** M0's limit, **within** Flex's 500 ops/s. Guests are not the constraint. The 13 is a measurement of the code as of 24 Oct; re-measure with the P0-2 `perf.minute` counters (database commands per page) before relying on it.
- **Connections (500):** ~5 pooled + ~6 monitoring sockets per server copy (3-node replica set) ≈ 11 → about 45 simultaneous server copies before the cap. Fluid compute at this traffic runs far fewer.

## 8. Architecture options (A–G)

| Option | Fixes the measured bottleneck? | Cost | Risk | Verdict |
|---|---|---|---|---|
| **A. Keep Next.js full-stack, optimise** | **Yes** — F1–F4 are code-level | none | Low | **Recommended** |
| B. Internal service layer | No — `src/lib/*/service.ts` already is one | none | Low | Not needed |
| C. Separate Express/Fastify backend | No — same reads, one more network hop, second deployment | +hosting | High | No |
| D. Always-on host (VPS/container) | Partly — one long-lived process would re-read less, but loses Vercel's scaling/CDN; cold starts measured mild already | +$ and ops work | Medium–High | No, unless Vercel costs grow |
| E. Upgrade Atlas | Removes the transfer cap and raises ops/s from 100 to up to 500, doesn't stop the wasteful reads | **Flex $8–$30/month** (M10 only if Flex runs near 400 ops/s) | Low, but Flex → M0 can't be undone in place | **Recommended after 24–48 h of new logs (revision 2)**, sooner if Atlas shows throttling; still do P1 |
| F. Redis/Upstash | No — the shop cache already serves from memory, faster than a network cache; Redis has its own transfer and command quotas | +$ | Medium | No |
| G. PostgreSQL (Supabase/Neon) | No — the engine isn't slow; read volume is. Full rewrite of 52 models, auth adapter, transactions | high | Very high | No |

## 9. Risks and limits of this audit

- No Atlas or Vercel dashboard access: tier, real region, transfer, throttling, ops/s, connections and per-request durations are taken from earlier screenshots or marked unverified.
- No `explain()` was run: an earlier read-only script against Atlas was refused by the permission system, and the audit was agreed read-only. DATABASE_OPTIMIZATION.md gives exact read-only commands to run.
- No production build or bundle analysis was run (it would share build folders with other sessions' work).
- Live timings are from a Mac on a home connection to bom1 (~45 ms network), guest only. Signed-in and staff pages were not timed live.
- The working tree holds another session's uncommitted change to `src/app/admin/products/*` and `src/components/filter-bar.tsx`; it was read but not audited.
