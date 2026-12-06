# Implementation plan — revision 2 (2 Dec 2026, afternoon)

Replaces revision 1. Nothing here is started by this session; every task waits for approval. Live = `upstream/main` `f31db38`.

## State of the branches (checked today)

| Ref | Contents | Live? |
|---|---|---|
| `f31db38` (`upstream/main`) | what customers get | yes |
| `3e61ae9` | connection fix: zlib, `attachDatabasePool`, idle 5 s, slow-command logs | no |
| `06506f7` | hearts / kit checkout / child names — **unrelated** | no |
| `e9d4def` (`fork/dev`, `upstream/dev`, local `dev`; by the parallel "Website slowness" session) | layout stops waiting for stock; stock shown up to 30 s old while one read refreshes | no |
| uncommitted (other sessions) | staff polling cut back, admin products list, delivery page | no |

A plain `dev` → `main` merge would now ship `06506f7` too. P0-1 avoids that.

## Review of `3e61ae9` (production readiness)

Verdict: **ready to ship**, with two follow-ups in P0-2.

- Connection settings are correct for Vercel: `minPoolSize 0`, `maxIdleTimeMS 5 s`. The driver measures idle time by wall clock, so a connection left over a suspend is discarded at the next checkout even if Vercel froze the copy before it was closed.
- `attachDatabasePool` (checked in `@vercel/functions` 3.12.0): on every `connectionCheckedOut` it calls `waitUntil` for `maxIdleTimeMS + 100 ms` (5.1 s), so the copy stays alive long enough to close idle connections. It needs `VERCEL_URL`/`VERCEL_REGION` and does nothing elsewhere.
  - **Cost to watch:** each burst of traffic keeps the function alive ~5 s longer. Check Vercel Usage (function duration / provisioned memory) a week after release.
- zlib: built into Node; Atlas supports it. Measured 933 KB → 176 KB per catalogue read (1 Dec).
- `monitorCommands: true` makes driver 7.5.0 deserialize every reply a second time to build the event (`lib/cmap/connection.js:323`).
  - Measured offline: a 1.3 MB catalogue-shaped reply takes ~5 ms to parse.
  - The catalogue copy is re-read about once a minute, so the cost is negligible.
- Logging is safe: only command name, collection and milliseconds are logged, never query values. A test checks this.
- Side effects:
  - `zod` patch bump 4.6.1 → 4.6.7.
  - `@vercel/functions` pulls in ~16 small packages, server side only.
- **Gaps (fixed in P0-2):**
  - It can't see a wait for server selection, e.g. a monitor connection that died while the copy slept.
  - It doesn't time new-connection setup (TLS + auth).
  - `db.failed` gives no error code, so expected duplicate-key errors can't be told apart from timeouts.

---

## P0 — Production stability, the existing connection fix, instrumentation

### P0-1 Release `3e61ae9` on its own
- **Change:** create branch `release/db-stability` at `3e61ae9`, add the P0-2 commit, push to `fork` then `upstream`, then open a PR into `main`. Vercel builds a preview of the branch automatically. Afterwards merge `main` back into `dev`, which is a clean merge because `dev` already contains `3e61ae9`.
- **Risks:**
  - The function lifetime extension (above).
  - One new connection (TLS + auth) after each idle gap longer than 5 s; measured in P0-2.
- **Rollback:** Vercel Instant Rollback to the previous production deployment, then revert the merge.
- **Accept when:**
  - The preview builds and `tests/db-connect.test.ts` passes.
  - Production logs one `db.indexes-built`.
  - The 5xx rate does not rise.
  - Vercel function GB-hours rise by no more than about 10% week on week.
- **Needs from you:** approval to push, and you merge the PR.

### P0-2 Instrumentation follow-up (small, in the same release)
- **Files:** `src/lib/db/connect.ts`, a new `src/lib/perf.ts` (~80 lines), tests.
- **Events to add:**
  - `connectionReady` with `durationMS`: how long a new connection takes to set up.
  - `serverHeartbeatFailed`, and a server changing to `Unknown`: catches server-selection stalls.
  - The numeric error `code` on `db.failed`.
  - The slow threshold read from `DB_SLOW_MS` (default 2000).
- **One `perf.minute` line per active instance per minute:**
  - instance uptime (cold vs warm)
  - pages rendered (a counter in the root layout)
  - database commands: count, total ms, max ms, and the top collections
  - connections created, with average and max setup time
  - longest wait for a pool connection
  - heartbeats that failed
  - per cache key prefix: hits, stale serves, misses, refreshes, refresh ms
  - bytes per catalogue and stock refresh (`BSON.calculateObjectSize`, once per refresh)
- **Privacy:** key prefixes only (`header:*`, never a user id). No query values. `PERF_LOG=off` switches it off.
- **What it can't measure, and where to get it instead:**
  - Total request duration and cold starts: Vercel Observability, which comes with Pro.
  - Response serialization: estimated as Vercel duration minus database time, and profiled locally in P3.
- **Cost:** at most 1 line per minute per instance plus slow-command events.
- **Accept when:**
  - Unit tests prove no values or ids are logged.
  - Overhead is under 0.2 ms per request in a micro-benchmark.
  - The lines appear on the preview deployment.

### P0-3 Find the cause of the stalls, don't assume it
After P0-1/P0-2 go live, observe for 48 h. Read the Vercel logs and Atlas Metrics (Network, Opcounters, Connections, Activity Feed), and run a spaced probe of at most 200 guest GETs a day.

| Evidence | Points to |
|---|---|
| `db.failed` with network timeouts around 15 s, normal `connectionReady` | dead pooled connections (should be gone after `3e61ae9`) |
| `db.slow` on large finds, growing with size; 7-day Bytes Out over 10 GB or an Atlas throttling notice | M0 transfer throttling |
| Opcounters near 100/s, waits of about 1 s per connection | M0 operations throttling |
| `db.slow-connection` | pool exhaustion |
| heartbeat failures before slow requests | server selection after a suspend |
| none of these, but long Vercel durations | not the database (CPU, rendering, external calls) |

### P0-4 Atlas Flex: I agree, with a condition
Flex costs $8–$30 a month:
- $8 covers 100 ops/s and rises to $30 at 500 ops/s.
- Data transfer is unlimited, storage is 5 GB.
- The connection limit stays 500, so pool sizing is unchanged.

Your 1 Dec chart already showed ~19 GB/week against M0's 10 GB, so the production metrics justify it.

- **When:** upgrade once P0-1 has 24–48 h of logs, so we keep a clean before/after. Upgrade straight away if the Atlas Activity Feed shows throttling now or customers are complaining.
- **How:**
  - Atlas → cluster → upgrade to Flex, at a quiet hour.
  - Confirm whether the connection string changes; if it does, update the Production `MONGODB_URI` on Vercel and redeploy.
  - Check Flex's backup terms on the upgrade screen.
- **Rollback:** none in place (Flex → M0 means dump and restore), so decide deliberately.
- **What it doesn't fix:** the wasteful re-reads. Those are still P1.

### P0-5 Real-user Web Vitals, moved up from P2
- **Change:** `useReportWebVitals` from `next/web-vitals` (built in, no new dependency) in `src/components/analytics.tsx` sends `web_vitals` events (name, value, rating, cleaned page address) through the existing queued `gtag`. Shoppers only (GA is already off for staff).
- **Accept when:** events show in GA4 DebugView, and 7 days of p75 LCP/INP/CLS per page type are available as the baseline for P2.

---

## P1 — Root layout, stock cache, catalogue transfer, cache invalidation

### P1-1 Finish and verify `e9d4def` (stock-independent layout + stock served stale while refreshing)
It already covers the layout's menu, Offers link and shelf photos (`catalogueFor`), and single-flight refresh (`hit.next`). Gaps to close:
1. **Make the windows configurable:** `STOCK_FRESH_SECONDS` (default 5) and `STOCK_STALE_SECONDS` (default 30), validated in `src/lib/env.ts`.
2. **Keep stock out of informational pages:** the layout's basket goes through `resolveBasketLines` → `shopShelf()` (stock). The layout only uses quantity and price, so give it a stock-free variant (`src/lib/commerce/basket-lines.ts`, `service.ts:43-58`, `guest-cart.ts:79-102`). The basket page and checkout keep stock.
3. **Keep background refreshes alive on Vercel:** wrap the refresh promise in `waitUntil` from `@vercel/functions`. It is a no-op outside Vercel and safe in scripts and tests. `next/server` `after()` is the wrong fit: it delays the start until the response is sent and throws outside request scope.
4. **Restore single-flight after writes:** during the 2 s after a write, `shared()` starts a new read on every request. P1-4 removes that window.

- **Accept when:**
  - Live probe: `/`, `/p/team` and `/serviceability` p50 ≤ 0.4 s at 8 s gaps (now ~1.1 s).
  - `perf.minute` shows at most 1 stock refresh per 5 s per instance, and none caused by `/p/*` pages for visitors without a basket.
  - The P3-3 correctness suite passes.
- **Rollback:** revert the commits.

### P1-2 Essential vs non-essential layout data
| Data | Kind | Plan |
|---|---|---|
| theme and settings, locale, categories and sections, Offers flag, areas | in memory | keep blocking |
| `currentUser` | 1–2 small reads | keep blocking: it decides the staff vs shop shell and whether GA runs |
| basket quantities | 1 read | keep blocking, but start it in parallel with the user read (`layout.tsx:91`), so ADD buttons and the basket bar never flicker |
| welcome strip, school link | 30 s per-user cache | keep blocking: changes header height, so streaming it would shift the layout |
| unread bell badge | 30 s per-user cache | keep |
| feedback prompt (`pendingFeedbackOrder`, aggregation + `$lookup` on every signed-in shopper page) | DB | `<Suspense fallback={null}>`: it is a bottom sheet, so no layout shift |

Wrapping the whole header in Suspense is **not** recommended. After P1-1 its reads are in memory, so streaming saves tens of ms and risks layout shift.
- **Accept when:**
  - Layout-spec screenshots are unchanged.
  - Signed-in page database commands drop by 1–2.
  - CLS from P0-5 doesn't rise.

### P1-3 Separate product-card data from product-page detail
- **Audit:**
  - `description`, `highlights`, `specifications` and `dietaryTags` are read only by `products/[slug]` and `school/products/[slug]` (and the JSON-LD).
  - Cards, search, basket and related items need slug, name, brand, cover image, category, alsoOn, aliases, bestseller/featured, createdAt, providerId, gstRatePercent (schools), plus pack price, MRP, label, maxQuantity, sku and schoolPricePaise.
  - Never needed: `hsnCode`, `status`, `showTo*`, `deletedAt`, `updatedAt`, `__v`, `categoryId`, and on packs `unit`, `packQuantity`, timestamps.
- **Change:**
  - `.select()` card fields in `catalogueFor` (`queries.ts`).
  - A per-product `productDetail(id)` read, cached under the catalogue domain (P1-4).
  - Split the `CatalogItem` type so the compiler finds every remaining reader of detail fields.
- **Measure first:** on staging (P3-1), use `$bsonSize` (full vs projected) to get the reduction without compression; then compare `perf.minute` bytes before and after. An offline synthetic test suggests ~6× smaller, but that is not a measurement.
- **Accept when:**
  - The measured uncompressed bytes per catalogue refresh drop by the amount measured on staging.
  - Product page, JSON-LD (`tests/seo.test.ts`) and `tests/catalog.integration.test.ts` are unchanged.

### P1-4 Scoped, transaction-safe invalidation (one version per data domain)
**Domains and the cached keys each one clears:**
- catalogue (products, packs, categories, synonyms, reviews, providers) → `shelf:*`, `categories`, `synonyms`, `product-detail:*`
- promotions → `live-offers`, `header:*`
- settings → `shop-settings-*`, `delivery-rules`, `tax-profile`
- areas → `area-*`

**Stock is deliberately excluded.** Every checkout would `$inc` one shared version document inside its transaction, so unrelated checkouts would conflict and retry on the most critical path. Stock stays time-based (P1-1), and checkout stays authoritative.

**Mechanism:**
- **Storage:** one `appNotes` document per domain, `{_id: "v:catalog", v}`.
- **Write hooks:** extend `clearsShopCache` into per-domain hooks.
  - Inside a transaction (session from `getOptions().session`, `$session()`, or the `insertMany`/`bulkWrite` options), bump the version **with that session**. It then commits or aborts with the data, and `withTransaction` retries redo it. Clear this instance's cache only on the session's `ended` event, and only if `transaction.isCommitted` (checked in driver 7.5.0).
  - Outside a transaction the write is already durable, so bump and then clear.
  - This removes the global 2 s distrust window.
- **Reads:**
  - A background check (single-flight, at most every 15 s, wrapped in `waitUntil`) reads all versions in one ~200-byte query.
  - Entries are tagged with the version read **before** their data, so a write that commits mid-refresh triggers another refresh.
  - When storing a refresh, an older result never replaces a newer one.
- **Safety net:** a 15-minute maximum age for direct Atlas edits, raw-driver writes, and the rare failed bump (logged as `cache.bump-failed`). There are no raw writes to these collections in `src/`; the scripts use Mongoose.
- **Promotions:** a promotion bump inside checkout adds no new contention, because checkout already `$inc`s the same Promotion document.

**Compared with native Next.js caching:**

| Option | Shared across instances | New cost | Fit here |
|---|---|---|---|
| `use cache` (default) | no, in memory per instance like `shared()` | none | needs `cacheComponents: true`, which conflicts with the 16 `force-dynamic` routes; a large migration |
| `use cache: remote` / `unstable_cache` on Vercel | yes, tags propagate | Vercel cache reads (fees beyond included use) and a network fetch of ~1 MB per page read | 2 MB entry limit as the catalogue grows; JSON loses Date/ObjectId; implicit `_N_T_/layout` tags mean the 17 `revalidatePath("/", "layout")` calls would expire it on every basket-page edit and checkout |
| **Per-domain version docs + existing memory cache** | yes, within 15 s | ~200 bytes per check | **recommended**: smallest change, atomic with transactions, works in dev, tests and scripts |

**`revalidatePath("/", "layout")` (17 calls):** there is no Next data cache today, so each call only re-renders the current page in the action's response. Basket ADD taps don't call it. Narrowing these calls gives no measurable gain unless Next caching is adopted, so I recommend leaving them.

- **Accept when:**
  - A two-cache integration test shows an edit on A visible on B within 15 s.
  - An aborted transaction neither bumps nor clears.
  - An offer used at checkout no longer clears the catalogue.
  - `perf.minute` catalogue refreshes ≈ catalogue edits + maximum-age refreshes (target ≤ 4 an hour per instance, from ~60).
  - Atlas Bytes Out over 7 days is below 10 GB on M0, or simply trends down on Flex.

### P1-5 Indexes only with `explain` evidence
Run the DATABASE_OPTIMIZATION.md §3.3 checks on staging with synthetic orders at today's scale and at 10×. A read-only `explain` on production runs only with your explicit OK. Add `{orderStatus:1, createdAt:-1}` and `{createdAt:-1}` only where a COLLSCAN examines many more documents than it returns.

---

## P2 — Frontend performance and signed-in query optimization
1. **CSS:** load `staff.css` only from the staff layouts. Run a coverage analysis across every `layout.spec` route at 360/412/768/1280 px and in each UI state (menus, sheets, basket bar, empty states, errors) **before** removing any rule, then remove in small batches with screenshot diffs and `SCREENS=android`.
2. **JS bundle composition:** analyze a production build in a separate worktree; move staff-only or rarely used client code behind `next/dynamic`; check for unnecessary `"use client"` boundaries.
3. **RSC payload per route** (home is 172 KB): measure with `RSC: 1` requests and trim props passed to client components.
4. **`srcset`:** set `images.deviceSizes`/`imageSizes` in `next.config.ts`.
5. **Low-end Android:** Playwright on Pixel with 4–6× CPU throttling.
   - Time search typing, catalogue filter/sort (`browseCatalog` over 599 items) and add-to-basket.
   - Use the React Profiler for re-renders (e.g. whether `BasketProvider` updates re-render every card).
   - Change anything only where a step exceeds 50 ms.
6. **Signed-in reads:** `currentUser` with `.select(...).lean()`; basket read in parallel (P1-2).
7. **Rate limiting (conditional):** keep the database limiter for OTP, sign-in, payments, PDFs, export and chat.
   - Only suggestions and staff polls could move to an in-memory limiter. That limit is per instance, so N instances allow up to N× (≤ 3× at today's traffic).
   - The endpoints are read-only and in-memory, so abuse costs only CPU, and Vercel's platform DDoS protection still applies.
   - **Do it only if** Opcounters show these writes matter. On Flex (500 ops/s) they likely won't, so keep it as is.
8. **Staff dashboard:** `.select().lean()` on its order list. Coordinate with the session that is cutting back staff polling.

## Staging isolation (checked in code 2 Dec; the Vercel settings themselves are NOT verified — Vercel needs your sign-in)

**What to look at in Vercel (Project → Settings → Environment Variables), for the Preview environment — any variable that exists there is used by every preview, including the preview of each release pull request:**
- `MONGODB_URI`: is it the production cluster (any database name)? README says previews should use `agarwal_dev`; whether that is a different *cluster* is unknown. A preview that is visited runs `indexesOncePerDeploy` against whatever database it points at (idempotent, but it leaves an `appNotes` marker that makes production rebuild its indexes once) and counts against that cluster's operations and transfer.
- Any of `SMTP_*`, `MINIMOTH_*`, `RAZORPAY_*`, `ONLINE_PAYMENTS`, `CLOUDINARY_*`, `VAPID_*`, `GOOGLE_*`, `GA_MEASUREMENT_ID` set for Preview (real mail, SMS, payments, uploads, push, sign-in, analytics).
- `CRON_SECRET`, `BETTER_AUTH_SECRET`/`AUTH_SECRET`: the same as production?
- Deployment Protection is on for previews.

**What a staging deployment needs (its own Atlas *project* with its own free cluster: a project allows only one free cluster; no paid tier, so no cost):**

| Setting on the staging deployment only | Why (from the code) |
|---|---|
| `MONGODB_URI` = the staging cluster | inventory, accounts, orders, payments records, transfer and operations limits all stay there |
| `APP_ORIGIN` = its own `https://…` URL | production mode refuses a non-https origin (`src/lib/env.ts`) |
| own `BETTER_AUTH_SECRET`, `AUTH_SECRET`, `CRON_SECRET` | sessions and cron calls from one can't work on the other |
| `MOCK_OTP=true` and `ALLOW_MOCK_OTP_IN_PRODUCTION=true`, `MINIMOTH_*` unset | no SMS: `sendCode` returns at once when `MOCK_OTP` is true (`src/lib/auth/sms.ts`) |
| `SMTP_*`, `EMAIL_FROM` unset | no email: in production mode `sendEmail` throws "not configured" instead of sending (`src/lib/email/send.ts`); a flow that needs mail will show its error, which is the safe failure |
| `ONLINE_PAYMENTS`, `RAZORPAY_*` unset | `paymentsEnabled()` is false; cash on delivery only (`src/lib/payments/provider.ts`) |
| `CLOUDINARY_*` unset | uploads would go to local disk, which Vercel does not keep; photos not needed for load tests |
| `VAPID_*`, `GOOGLE_*`, `GA_MEASUREMENT_ID` unset | no push, no Google sign-in, no analytics events from tests |

Crons do not run on previews (README). Staging data is generated (users, orders) plus a copy of the catalogue collections only if you approve that one-time read.

## P3 — Load testing, verification and regression
1. **Isolated staging** (your action, infrastructure):
   - A separate Atlas project with its own cluster for Vercel **Preview** `MONGODB_URI`. An earlier session's note says previews use `agarwal_dev` **on the production cluster** (**unverified**: check the Preview `MONGODB_URI` in Vercel); if so, staging tests would consume production's ops and transfer.
   - Data: a copy of the public catalogue collections only (products, packs, inventory, categories, areas, non-secret settings, synonyms, providers). No users, orders, addresses or sessions; synthetic ones are generated instead. The copy needs your OK, as a one-time ~2 MB read.
2. **Before/after:** the BASELINE §2 probe, `perf.minute` and Atlas metrics around every P0/P1 change.
3. **Inventory and checkout correctness suite.** Already covered: `commerce.integration` "prevents overselling across concurrent customers", reservations and release. Add:
   - 10 concurrent checkouts for the last unit: exactly 1 succeeds and `reserved` = 1
   - a stale display showing a pack available: checkout refuses it with the existing message
   - cancel → release, and admin stock adjustments, visible within the stock window
   - an expired payment reservation is released
   - concurrent use of a coupon at its global limit: exactly the limit succeeds
   - a price changed while a basket is open: the order uses the current price. Checkout reads packs inside its transaction (`service.ts:162-166`); confirm `bestPromotion` also reads fresh.
4. **Load test on staging only:** 1/10/25/50/100 virtual users with guest and signed-in mixes, 3–8 s think time, cold and warm runs. Targets: p95 < 500 ms on warm reads, error rate < 1%, Atlas ops under the tier limit.
5. **Regression:** typecheck, lint, vitest, the full Playwright suite, layout spec at both widths, and `SCREENS=android` for CSS changes.

## P4 — Infrastructure, only where justified
- Atlas Flex: see P0-4.
- M10 only if Flex runs at a sustained ~400 ops/s or more, or if Performance Advisor is needed.
- No Redis, no separate backend, no host change, no PostgreSQL, unless P3 benchmarks show a clear benefit.

## Where I agree and disagree with the brief
- **Agree:**
  - Isolated release of `3e61ae9`.
  - Diagnose the stalls with logs rather than assume.
  - Flex now that the metrics show the limit exceeded.
  - Stock-independent layout, configurable stale-while-revalidate, single-flight.
  - No delta stock sync yet.
  - Scoped, transaction-safe invalidation.
  - Card/detail split.
  - RUM moved early.
  - Coverage before deleting CSS.
- **Disagree or qualified:**
  1. A per-domain version for **stock** would serialize checkouts, so stock stays time-based.
  2. Native Next caching doesn't fit without the Cache Components migration (`use cache` is per-instance by default), or adds Vercel fees and a 2 MB limit (`unstable_cache`).
  3. Narrowing `revalidatePath` scopes has no measurable effect today.
  4. Suspense only for the feedback sheet, not the header.
  5. `after()` is the wrong tool for starting a background refresh; `waitUntil` is right.
  6. In-memory rate limits only if Opcounters show the need, and likely unnecessary on Flex.
