# Database optimization — MongoDB Atlas

Audit date 2 December 2026, read-only. "Live" = `upstream/main` `f31db38`; "dev" = `3e61ae9`. No index, query or setting was changed, and no command was run against Atlas.

## 1. Connection management audit

Single entry point: `src/lib/db/connect.ts`. Every model query, better-auth (`src/lib/auth/better-auth.ts:32-49`), crons and route handlers go through `connectDB()` / `mongoClient()`. Raw collections are used only via `mongoose.connection.collection(...)` (retention, `appNotes`) on the same client.

| Check | Status | Evidence | Note |
|---|---|---|---|
| New connection per request? | **No** — already optimized | `connect.ts:62-99` client cached in `globalThis.mongoClients` by URI | |
| Reusable client / singleton | Already optimized | `connect.ts:6-9`, `:62-99` | One client for Mongoose + better-auth (`mongoose.connection.setClient`, `:140`) |
| Pending connection promise cached | Already optimized | `connect.ts:133-150` `globalDB.mongoPromise` | Concurrent first requests share one connect |
| Failed promise recovers | Already optimized | `connect.ts:145-148` resets `mongoPromise` on failure | |
| Race on init | Already optimized | same | |
| Dev hot-reload leaks | Already optimized | `globalThis` storage | |
| Closed after each request | No (correct) | no `close()` in request paths | |
| Connection leaks | None found | | |
| Mongoose model recompilation | Already optimized | `mongoose.models.X \|\| mongoose.model(...)` in every models file | |
| Node runtime only | Already optimized | no `runtime = "edge"`; DB never imported in client components (`server-only` on session) | |
| Warm instances reuse connections | Live: yes, but connections held over a Vercel suspend may be dead (§2). Dev: `attachDatabasePool` + 5 s idle | `connect.ts:82-94` | Fixed on dev, not live |
| Connect at server start | Already optimized | `src/instrumentation.ts` | |
| Index creation at start | Already optimized | `connect.ts:18-22` autoIndex/autoCreate off on Vercel; `indexesOncePerDeploy` `:123-131` | |

### Options (driver `mongodb ~7.5`, via Mongoose 9)

| Option | Live (`f31db38`) | Dev (`3e61ae9`) | Assessment |
|---|---|---|---|
| `maxPoolSize` | 5 | 5 | Right for M0's 500-connection cap (a pool of 10 caused a 5-minute outage under a 1,000-user test on 24 Oct). Per server copy, applies per replica-set member; reads go to the primary. |
| `minPoolSize` | 1 | 0 on Vercel, 1 elsewhere | Dev is right for a suspendable function. |
| `maxIdleTimeMS` | 60 000 | 5 000 on Vercel | Vercel's guidance for suspended functions is a short idle time *with* `attachDatabasePool`; dev does both. |
| `maxConnecting` | 4 | 4 | Fine. |
| `serverSelectionTimeoutMS` | 5 000 | 5 000 | Fine (fails fast when Atlas is unreachable). |
| `connectTimeoutMS` | 10 000 (Vercel) | same | Fine. |
| `socketTimeoutMS` | 15 000 (Vercel) | same | Caps a hung query; a dead connection costs up to 15 s before the read is retried. Keep; the dev fix should make it rare. |
| `waitQueueTimeoutMS` | 10 000 (Vercel) | same | Fine. |
| `compressors` | none | `["zlib"]` | **Ship.** Measured 933 KB → 176 KB per catalogue read. Atlas supports zlib/snappy/zstd; zlib needs no native add-on. |
| `monitorCommands` + slow log | no | yes, `watchSlowQueries` ≥ 2 s | **Ship.** Logs only command name, collection and time (no query values). Reviewed in revision 2: with monitoring on, driver 7.5.0 parses each reply a second time (`node_modules/mongodb/lib/cmap/connection.js:323`); measured offline ~5 ms for a 1.3 MB reply, negligible at one catalogue read a minute. It can't see server-selection waits or connection setup time; P0-2 adds both. |
| `attachDatabasePool` | no | yes, on Vercel | Reviewed (`@vercel/functions` 3.12.0, `db-connections/index.js`): on each `connectionCheckedOut` it holds the invocation open with `waitUntil` for `maxIdleTimeMS + 100 ms` ≈ 5.1 s, bounded by the function deadline; no-op without `VERCEL_URL`/`VERCEL_REGION`. Cost: a few more seconds of billed function time after each burst. Check Vercel Usage a week after release. |
| `bufferCommands` | default (on) | default | Fine: queries wait for `connectDB()`; nothing runs before the client connects for more than `serverSelectionTimeoutMS`. |
| `retryReads` / `retryWrites` | default (on) | default | Fine; a read that times out on a dead socket is retried once. |
| Read preference | default `primary` | same | Fine for M0 (secondaries are not worth reading from here). |
| Write concern | default (`majority`) | same | Keep; checkout uses transactions. |
| `autoIndex` / `autoCreate` | off on Vercel | same | Correct. |

### Pool and connection-count estimate

Per server copy: up to 5 pooled connections to the primary + 2 monitoring sockets per member × 3 members ≈ **11 connections**. M0 allows 500 → about **45 server copies** at once before refusals. Fluid compute serves many requests per copy, so at current traffic the copy count is small. **Verify** on Atlas → Cluster0 → Metrics → *Connections* (peak during the busiest hour).

## 2. Why connections stall (live)

A Vercel function copy is suspended between requests. TCP connections in its pool can be dropped by the network while it sleeps; the driver does not notice until it uses one, so the next query waits the full `socketTimeoutMS` (15 s) and is retried. Dev's `attachDatabasePool` keeps the copy alive long enough to close idle connections (idle 5 s) before suspension, so a woken copy opens fresh ones instead (one TLS handshake, tens of ms in Mumbai). This is cause (b) of the 14–15 s stalls; cause (a) is a throttled network (§5). The dev logs (`db.slow`, `db.failed`, `db.slow-connection`, `db.no-connection`) separate the two.

## 3. Indexes

### Existing schema-declared indexes (built once per deployment by `src/lib/db/indexes.ts`)

Highlights relevant to hot paths (full list: `grep -n "index(" src/lib/*/models.ts src/lib/db/models.ts`):

| Collection (model) | Index | Serves |
|---|---|---|
| users | `{phone}` unique partial, `{email}` unique partial, `{roles, active, createdAt}` | sign-in, staff lists |
| authSessions | `{token}` unique, `{userId}` (`connect.ts:106-116`) | every signed-in request |
| authAccounts / authVerifications / authRateLimits | `{userId}`, `{providerId, accountId}` / `{identifier}` / `{key}` | sign-in |
| products | `{slug}` unique, `{categoryId, status}`, `{status, showToSchools}`, `{providerId}` sparse | product page, staff |
| productvariants | `{sku}` unique, `{productId}` | packs |
| inventoryitems | `{variantId}` unique | stock |
| orders | `{number}` unique, `{customerId, idempotencyKey}` unique, `{familyId, createdAt}` partial, `{customerId, createdAt}`, `{assignedTo, deliveryStatus}`, `{"items.variantId", createdAt}`, `{billShareToken}` unique sparse, `{"providerBills.issuedAt"}` sparse | account pages, riders, related items |
| cartlines | `{customerId, variantId}` unique | basket |
| guestcarts | `{tokenHash}` unique, TTL `{expiresAt}` | guest basket |
| notifications | `{userId, readAt, createdAt}`, TTL | header bell |
| ratelimits | `{key}` unique, TTL `{expiresAt}` | rate limiting |
| orderfeedbacks | `{orderId}` unique, two state indexes, TTL | feedback prompt |

**Not verified:** which of these exist on Atlas right now (the build runs at first start of each deployment and logs `db.indexes-built`; a failure logs `db.index-failed`). No redundant or duplicate indexes were found in the schemas; whether any are unused needs `$indexStats` (§3.4).

### 3.1 Query patterns without a supporting index

| Query | File | Today | Grows with |
|---|---|---|---|
| `orders.find({orderStatus:"placed", createdAt:{$gt}}).sort({createdAt:-1}).limit(20)` every 20 s per open staff tab | `src/app/api/staff/new-orders/route.ts:39-43` | collection scan + in-memory sort (suspected) | orders |
| `orders.countDocuments(<status filter>)` × 9 per dashboard, ~13 counts per minute per staff tab | `src/app/admin/page.tsx:90`, `src/lib/admin/work-queues.ts:269-306` | collection scans | orders |
| `orders.aggregate([{$match:{createdAt range, orderStatus $ne}}, $group])` today/yesterday takings | `src/app/admin/page.tsx:44-50` | collection scan | orders |
| `orders.find(...).sort({createdAt:-1}).limit(50)` dashboard list | `src/app/admin/page.tsx:89` | scan + sort, full documents returned | orders |
| `orders.aggregate([{$match:{createdAt ≥ 180 days}}, $unwind items, $group])` | `src/lib/catalog/related.ts:37-46` | scan; once a minute per server copy | orders |
| `inventoryitems.countDocuments(LOW_STOCK)` (`$expr`) | `src/lib/inventory/low-stock.ts:15` | always a scan (an `$expr` comparing two fields can't use an index) | packs — fine at ~900 |
| `products.find(shopperVisible).sort({bestseller:-1, createdAt:1})` | `src/lib/catalog/queries.ts:115-118` | scan + sort of ~600–1,000 docs once a minute | products — fine; whole collection is wanted |
| Staff searches with case-insensitive regex (`number`, `address.name`, `address.phone`) | `src/app/admin/page.tsx:80-82`, `src/app/admin/complaints/page.tsx:37` | scan | orders — acceptable for staff-only, rare |

### 3.2 Proposed indexes (add to the schema; built by the existing once-per-deploy step)

**Run the `explain` checks in §3.3 first; add an index only where the plan shows `COLLSCAN` with `totalDocsExamined` far above `nReturned`.**

1. **orders `{ orderStatus: 1, createdAt: -1 }`**
   - Supports: new-order bell (`orderStatus` equality, `createdAt` range + sort — equality first, then the sort/range field), the "To confirm" and "Cancelled" counts (prefix), `staffCounts.orders`.
   - Storage: ~40–50 bytes per order (estimate) → ~50 KB per 1,000 orders. Writes: one more index entry on insert and on each status change.
   - Expected: `IXSCAN`, `totalDocsExamined` ≈ `nReturned` (≤ 20) instead of every order.
2. **orders `{ createdAt: -1 }`**
   - Supports: takings (`createdAt` range; `orderStatus $ne` filtered after), the default dashboard list (sort + `limit 50`), the "popular" aggregation (180-day range), the date-range export (`api/staff/export/[report]/route.ts:23`).
   - Storage/writes as above (insert only; `createdAt` never changes).
3. **inventoryitems `{ updatedAt: 1 }`** — *only if* stock switches to "rows changed since the last read" (IMPLEMENTATION_PLAN P1-3). Not needed otherwise.

Not proposed: indexes on `fulfilmentStatus`/`deliveryStatus` combinations (low selectivity, small collection — revisit when orders pass ~10,000), text indexes (search runs in memory on the cached shelf; Atlas Search exists behind `ATLAS_SEARCH_ENABLED`, `queries.ts:178-203` — whether it is switched on in production is **unverified**).

### 3.3 Read-only verification commands (mongosh connected to the cluster, or Atlas → Data Explorer → *Explain*)

All of these only read. Run them outside the shop's busiest hour (each counts against M0's 100 ops/s, trivially).

```js
use agarwal
// sizes: what each full read really costs
["products","productvariants","inventoryitems","orders","users","authSessions","cartlines","guestcarts","ratelimits"]
  .forEach(c => { const s = db.runCommand({ collStats: c }); print(c, s.count, "docs", s.size, "bytes", s.avgObjSize, "avg"); });

// 1. new-order bell
db.orders.find({ orderStatus: "placed", createdAt: { $gt: new Date(Date.now() - 11 * 60000) } })
  .sort({ createdAt: -1 }).limit(20).explain("executionStats")

// 2. takings (today)
db.orders.explain("executionStats").aggregate([
  { $match: { createdAt: { $gte: new Date(new Date().toISOString().slice(0, 10)) }, orderStatus: { $ne: "cancelled" } } },
  { $group: { _id: null, orders: { $sum: 1 }, sales: { $sum: "$totalPaise" } } }])

// 3. dashboard list
db.orders.find({}).sort({ createdAt: -1 }).limit(50).explain("executionStats")

// 4. stock read and shelf read (what every server copy repeats)
db.inventoryitems.find({}, { variantId: 1, onHand: 1, reserved: 1 }).explain("executionStats")
db.products.find({ status: "published", showToCustomers: { $ne: false } }).sort({ bestseller: -1, createdAt: 1 }).explain("executionStats")

// 5. signed-in hot path (should already be IXSCAN)
db.authSessions.find({ token: "x" }).explain("executionStats")
db.cartlines.find({ customerId: ObjectId() }).explain("executionStats")
db.notifications.explain("executionStats").count({ userId: ObjectId(), readAt: null })
```

In each result read: `queryPlanner.winningPlan` (`COLLSCAN` vs `IXSCAN`, any `SORT` stage = blocking in-memory sort), `executionStats.totalDocsExamined`, `totalKeysExamined`, `nReturned`, `executionTimeMillis`. Do not trust that an index is used because it is in a schema.

### 3.4 Unused-index check

```js
db.orders.aggregate([{ $indexStats: {} }])   // per index: accesses.ops since the last server restart
```
Counters reset when Atlas restarts a member, so read them after at least a week of normal traffic. If M0 refuses `$indexStats`, the Atlas UI *Indexes* tab shows usage. (Performance Advisor and the Query Profiler are not available on M0.)

### 3.5 Safe index deployment plan

1. Run §3.3, save the outputs.
2. Add the index to the schema in `src/lib/commerce/models.ts` (one line each) — the project's mechanism builds it at the first server start of the next deployment (`indexesOncePerDeploy`, logged as `db.indexes-built`). On a few thousand documents the build takes well under a second; MongoDB builds indexes without blocking reads or writes.
3. Deploy to a **preview** first (it uses the `agarwal_dev` database), check `db.indexes-built` in its logs, then merge to `main`.
4. Re-run §3.3 on live: expect `IXSCAN` and examined ≈ returned.
5. Rollback: remove the schema line and `db.orders.dropIndex("orderStatus_1_createdAt_-1")` from mongosh/Atlas UI (dropping an index is instant and loses no data).

## 4. Query optimization opportunities

| Finding | File:line | Status | Recommendation | Impact |
|---|---|---|---|---|
| Full inventory re-read every 5 s, blocking every page | `src/lib/catalog/queries.ts:130`, `shop-cache.ts:45` | Incorrectly implemented | Layout stops depending on stock; stale-while-refresh for stock; later delta by `updatedAt` | **Critical** (−0.7–1 s TTFB, large transfer cut) |
| Full shelf re-read every ≥ 60 s per copy, all fields | `queries.ts:113-129` | Partially optimized | Version-stamp change detection; zlib (dev) | **Critical** for transfer |
| Whole-cache wipe on any write to 9 schemas, incl. offer use at checkout | `shop-cache.ts:81-105`, `commerce/service.ts:337` | Incorrectly implemented | Scoped invalidation by key prefix; share one read during the 2 s window | High |
| Rate-limit write on every suggestion / staff poll | `auth/rate-limit.ts:11` | Partially optimized | In-memory limiter for low-stakes endpoints | Medium |
| Dashboard reads 50 full orders, no `lean()`/projection | `app/admin/page.tsx:89` | Not implemented | `.select(<table columns>).lean()` | Medium |
| User read twice per signed-in request, full document | `auth/session.ts:15-16` | Partially optimized | Project `name phone email roles` + `lean()` | Low |
| 180-day `$unwind` of orders each minute per copy | `catalog/related.ts:37-46` | Partially optimized | `{createdAt:-1}` index + longer cache life (10–30 min) for this key | Low (grows) |
| `lean()` / projections elsewhere | many | Mostly already optimized | Catalogue, stock, staff products, new-orders, header use `lean()`/`select` | — |
| N+1 / queries in loops | support chat lists, Wishlist boards, kits list, checkout and basket fill from a kit/board: **fixed 2026-12-07** (`chat/service.ts` `unreadCounts`, `lists/service.ts` `describeGroups`, `commerce/service.ts`); crons (`engagement/stock-alerts.ts:62-70`, `commerce/basket-reminder.ts:41-45`, `payments/service.ts:571-581`) stay as loops | Fixed; crons acceptable | `tests/query-counts.integration.test.ts` counts database calls and fails if they grow with the rows; the crons are bounded (hourly/daily jobs, per-user claim writes) | — |
| Pagination | catalogue paginates in the browser (48 at a time); staff tables `limit` 50; account orders by customer index | Already optimized | — | — |
| Large `skip()` | none found | Not applicable | — | — |
| Base64 images in DB/API | none (photos are Cloudinary URLs; legacy local uploads served from disk) | Not applicable | — | — |
| Sensitive fields to the browser | `costPaise` is `select: false` (`models.ts:186`); catalogue JSON lists only card fields (`api/catalog/all/route.ts:17-38`) | Already optimized | — | — |

## 5. Atlas tier, region and throughput

### What the code and earlier evidence say (unverified today)

- Tier **M0** (free): code comments at `connect.ts:77-90`, `shop-cache.ts:6-8`; Atlas screenshots seen by earlier sessions.
- Region **AWS ap-south-1 (Mumbai)**; Vercel functions in **bom1** (`vercel.json:3`, confirmed by live `x-vercel-id: bom1::bom1`). Same city — no cross-region latency.
- M0 limits (Atlas documentation, checked 11 Oct by an earlier session): 100 operations/second, 500 connections, **10 GB in + 10 GB out per rolling 7 days**, after which Atlas throttles the cluster's network; 512 MB storage.
- Atlas network chart (user's screenshot, 1 Dec): ~31 KB/s out ≈ **19 GB/week**; operations ~1–3/s; the throttling chart was empty in that screenshot (so throttling is suspected from timings, not proven).

### How to verify each item (dashboard access needed)

| Item | Where |
|---|---|
| Tier, cloud, region | Atlas → Database → Cluster0 card (shows "M0 Sandbox", "AWS / Mumbai (ap-south-1)") |
| Storage used | Cluster0 → Metrics → *Logical Size* (M0 limit 512 MB) |
| Data transfer / throttling | Cluster0 → Metrics → *Network* (Bytes Out per second; × 604,800 ≈ bytes per week). Atlas also emails/alerts when a free cluster is throttled; check Project → Alerts / Activity Feed |
| Operations per second | Metrics → *Opcounters* (limit 100/s on M0) |
| Connections | Metrics → *Connections* (limit 500) |
| Query targeting | Metrics → *Query Targeting* (scanned objects / returned; > 1,000 means scans) |
| Backend region / runtime | Vercel → Project → Settings → Functions (region bom1, Fluid compute on/off, Node version) |
| Request durations, cold starts | Vercel → Project → Logs (Pro keeps ~1 day), filter by path; after `3e61ae9` ships also search `db.` |
| Backend ↔ DB latency | after `3e61ae9`: `db.slow` lines; or temporarily lower `watchSlowQueries` threshold in a preview |

### Throughput and capacity analysis

- **Transfer:** one continuously visited server copy re-reads the shelf (~0.93 MB) up to 60×/h and the stock (~0.08–0.1 MB, estimated from 896 packs) up to 720×/h ≈ **110–130 MB/h ≈ 2.7–3.1 GB/day** uncompressed. Multiple copies multiply it; quiet hours reduce it. That is the right order of magnitude for the observed 19 GB/week. After P0 (zlib) roughly ÷5; after P1 (change detection + stock stale/delta) the shelf is re-read only on edits and stock reads shrink to the rows that changed.
- **Operations:** guest page 0–3 ops; signed-in page ~13 ops (24 Oct measurement); full purchase journey ~250–270 ops. M0's 100 ops/s ≈ 7–8 signed-in page loads per second ≈ **20–25 signed-in shoppers clicking at the same moment**, or ~75 signed-in shoppers browsing with ~10 s between pages. 100 concurrently active signed-in shoppers would exceed it.
- **Connections:** ~11 per server copy (§1) → cap at ~45 copies.

### Recommendation (revision 2)

1. Ship `3e61ae9` on its own branch (IMPLEMENTATION_PLAN.md P0-1/P0-2) and read the logs for 24–48 h.
2. **Upgrade to Atlas Flex.** Verified on MongoDB's docs today: billed hourly, $8–$30 a month (the price follows operations per second: $8 at the 100 ops/s base, up to $30 at 500 ops/s), unlimited data transfer, 5 GB storage, 500 connections, no private endpoints, no continuous backup. For this shop (a few MB of data, ~19 GB/week of reads on a 10 GB/week cap) it is cheap headroom and removes the transfer-throttle theory from the picture. Reasons to wait the 24–48 h: a clean before/after of the code fixes, and checking Flex's backup terms on the upgrade screen. Reasons not to wait: an Atlas throttling notice, or customers complaining.
3. Flex does **not** raise the connection cap (500), so keep `maxPoolSize: 5` and the instance estimate in §1.
4. Flex does not make the repeated full-catalogue re-reads sensible. P1 still removes them: they cost operations and CPU even when transfer is free.
5. M10 only if Flex runs near 400 ops/s sustained, or Performance Advisor / Query Profiler is needed. Flex → M0 can't be undone in place (dump and restore), so decide deliberately.

## 7. Diagnosing the 14–15 s stalls (do not assume the cause)

Nothing below is concluded yet; each row says what result would prove it.

| Candidate cause | Evidence that proves it | Evidence that rules it out |
|---|---|---|
| Dead pooled connection after a Vercel suspend | `db.failed` with a socket/network timeout near 15 s, or `db.slow` ~15 s on small commands; after `3e61ae9`, they vanish | No such lines; slow requests with normal command times |
| M0 transfer throttling | Atlas Activity Feed / Metrics notice of throttling; Bytes Out near or over 10 GB for 7 days; `db.slow` proportional to payload size (large finds slow, tiny ones fast) | Transfer well under cap and small commands slow too |
| M0 operations throttling | Opcounters at ~100/s at the slow moments; waits of about a second per connection | Opcounters far below 100/s |
| Pool exhaustion | `db.slow-connection` (wait ≥ 2 s for a connection) | none logged |
| Server-selection stall (monitor connection died during suspend) | heartbeat failures (P0-2) just before slow requests | none |
| Not the database | Vercel request duration high but `perf.minute` command time low (CPU, rendering, external calls, cold start) | command time accounts for the duration |

## 8. Payload audit: what each reader needs

Product fields by reader, from the code (`grep` of `src/components`, `src/app`, `src/lib`):

| Reader | Needs |
|---|---|
| Product card, search, home rails, basket, wishlist, related rows, `/api/catalog/all` | slug, name (en/mr), brand, cover image (+`images` for the gallery only), categorySlug, alsoOn, aliases, bestseller/featured, createdAt, providerId; pack price, MRP, label, maxQuantity, sku |
| Product page | the above plus description, highlights, specifications, dietaryTags, all photos |
| School pages | adds gstRatePercent and schoolPricePaise |
| Admin | read their own fields from their own queries (already `select`ed) |
| Nobody on the shop | hsnCode, status, showToCustomers/showToSchools, deletedAt, updatedAt, `__v`, categoryId, dietaryTags (read only inside `queries.ts` for the product page), pack `unit`, `packQuantity`, timestamps |

Today `catalogueFor` (`queries.ts`) loads every product field and every pack field with `.lean()`. A synthetic benchmark (600 products with typical-length bilingual descriptions, three photos, highlights and specs) came to 1.33 MB as BSON; the same list without description, highlights, specifications, extra images and bookkeeping fields came to 0.21 MB. This is **illustrative, not a measurement of your data**. The real figure comes from running `$bsonSize` on staging and from the `perf.minute` bytes-per-refresh counter (P0-2), measured separately from compression. Plan: P1-3.

## 9. Cache design for the shop data (summary; full plan in IMPLEMENTATION_PLAN.md P1-4)

Write paths that can change what the cache holds, and how each is covered:

| Write path | Today | Plan |
|---|---|---|
| Mongoose `save` / `updateOne` / `updateMany` / `findOneAndUpdate` / `deleteOne` / `deleteMany` on the 9 cached schemas | post hooks `changed()` clear everything and distrust reads for 2 s (`shop-cache.ts:81-105`) | per-domain hooks; inside a transaction bump the domain's version with the same session and clear only after the commit is confirmed |
| `insertMany`, `bulkWrite` | `post("insertMany")`, `post("bulkWrite")` hooks | same hooks, session read from the options |
| Raw collection writes | none found in `src/` on these collections; `scripts/migrate-*` use Mongoose | covered by the 15-minute maximum age |
| Aborted transaction or `withTransaction` retry | post-hooks run after the operation, before commit; an abort can leave a cleared cache that refills from old data | version bump is inside the transaction so it aborts with it; clear only when `session.transaction.isCommitted` |
| Another Vercel instance | learns only when its own 60 s copy expires | checks the ~200-byte version document at most every 15 s |
| Direct edit in Atlas | not seen until expiry | maximum age 15 min |
| Failed version bump | n/a | `cache.bump-failed` logged; maximum age is the backstop |
| Deleted document | hooks cover `deleteOne/deleteMany`; soft deletes set `deletedAt` and are saves | same |
| Stock (`InventoryItem`) | never cleared by hooks; 5 s fresh, 30 s stale-while-refreshing | not versioned on purpose: a shared counter would serialize checkouts; checkout stays authoritative |

## 6. Schema design concerns

| Concern | Where | Assessment |
|---|---|---|
| Orders embed items, address, bill, provider bills | `commerce/models.ts:116-222` | Correct for an order (immutable snapshot). Makes full-document reads heavy → use projections in lists (F7). |
| Unbounded arrays | `products.images` capped at 10 (`catalog/photos.ts:8`); `orders.items` bounded by basket max; `families.adults/children`, `lists.items` user-bounded | No unbounded growth found. |
| Large documents | Products carry bilingual description, highlights, specifications | Fine individually; the cost is reading all of them every minute. A shelf projection that omits `description`/`specifications`/`highlights` (read per product page instead) would cut the shelf read further — only if change detection isn't enough. |
| Duplicated data | `categorySlug` alongside `categoryId`; `image` = first of `images` | Intentional, kept in step by code (`catalog/photos.ts:37-39`). |
| `$expr` low-stock filter | `inventory/low-stock.ts:15` | Can't use an index; acceptable at ~900 packs. |
| Growing collections without TTL | `auditlogs` (retention job deletes after `AUDIT_RETENTION_DAYS`), `authSessions` / `authVerifications` / `authRateLimits` (retention job daily, `retention.ts:60-79`), `orders`/`ordertimelineevents` (kept by design) | Handled. |
