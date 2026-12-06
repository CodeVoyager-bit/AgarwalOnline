# Optimization checklist

Statuses: Already optimized · Partially optimized · Not implemented · Incorrectly implemented · Requires runtime verification · Not applicable. Severity: Critical / High / Medium / Low / —. Details and evidence: [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md), [DATABASE_OPTIMIZATION.md](DATABASE_OPTIMIZATION.md).

## Database connection

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| Reusable client (no connection per request) | Already optimized | src/lib/db/connect.ts:62-99 | client cached on `globalThis` per URI | — | — | — | — |
| Cached pending connect promise, recovers on failure | Already optimized | src/lib/db/connect.ts:133-150 | `mongoPromise` reset in `.catch` | — | — | — | — |
| One pool for Mongoose + better-auth | Already optimized | src/lib/auth/better-auth.ts:32-49 | `mongoClient(env.MONGODB_URI)` reused | — | — | — | — |
| Model recompilation guard | Already optimized | src/lib/*/models.ts | `mongoose.models.X \|\| mongoose.model()` | — | — | — | — |
| No index builds at every start | Already optimized | src/lib/db/connect.ts:18-22, 123-131; src/lib/db/indexes.ts | autoIndex off on Vercel, once per deploy | — | — | — | — |
| Pool size vs M0 500-connection cap | Already optimized | src/lib/db/connect.ts:80 | `maxPoolSize: 5` after measured 24 Oct outage | — | — | — | — |
| Finite timeouts | Already optimized | src/lib/db/connect.ts:76 | connect 10 s, socket 15 s, wait queue 10 s on Vercel | — | — | — | — |
| Dead pooled connections after Vercel suspend | Partially optimized (fixed on dev, not live) | src/lib/db/connect.ts:82-94 | live: idle 60 s, no `attachDatabasePool`; 14–15 s stalls measured | Critical | Release `3e61ae9` from its own branch (`dev` now also holds unrelated `06506f7`) | Removes one stall cause | Low (written) |
| Wire compression | Partially optimized (dev only) | src/lib/db/connect.ts:90 | 933 KB → 176 KB per catalogue read | Critical | Ship `3e61ae9` (reviewed, ready) | ~5× less Atlas transfer | Low (written) |
| Slow/failed command logging | Partially optimized (dev only) | src/lib/db/connect.ts:29-54 | `db.slow` ≥ 2 s etc. | High | Ship `3e61ae9` | Tells which stall cause remains | Low (written) |
| Connect at server start | Already optimized | src/instrumentation.ts | `void connectDB()` | — | — | — | — |
| DB from Edge/client code | Not applicable | — | no Edge runtime, `server-only` | — | — | — | — |

## Database queries and indexes

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| Layout independent of stock | Partially optimized — fixed in `e9d4def` on dev, not live; basket still reads stock | src/app/layout.tsx:76-84; src/lib/catalog/queries.ts:294-302, 335-340 | `/p/team` 1.0–1.1 s at 8 s gaps vs 0.3 s within 5 s | Critical | Stock-free shelf view for categories/offers/photos | −0.7–1.0 s TTFB on most pages | Low |
| Stock never blocks a page | Partially optimized — `shared(key, load, 5, 30)` in `e9d4def` (dev, not live); windows hard-coded, refresh not wrapped in `waitUntil` | src/lib/catalog/queries.ts:130; src/lib/db/shop-cache.ts:45 | 5 s copy never served stale | Critical | Stale-while-refresh (cap ~30 s) for display; checkout already atomic (src/lib/commerce/service.ts:177-184) | Removes the last page-blocking read | Low–Medium |
| Shelf re-read only on change | Not implemented | src/lib/catalog/queries.ts:113-129; src/lib/db/shop-cache.ts | ~0.93 MB per copy per minute; ~19 GB/week Atlas out (suspected cause of stalls, unproven) | Critical | Per-domain versions (above), checked at most every 15 s; 15-minute maximum age for direct edits | > 90% less shelf transfer (est.) | Medium |
| Stock delta reads | Not implemented | src/lib/catalog/queries.ts:130 | ~900 rows every 5 s | High | `find({updatedAt: {$gt: last}})` + `{updatedAt:1}` index | Stock transfer → changed rows only | Medium |
| Scoped, transaction-safe cache invalidation | Incorrectly implemented | src/lib/db/shop-cache.ts:81-105; src/lib/commerce/service.ts:337 | any write to 9 schemas wipes all, incl. offer use at checkout; a post-hook can clear before a transaction commits or after it aborts | High | One version document per data domain (catalogue, promotions, settings, areas), bumped inside the same transaction; clear only after confirmed commit; stock not versioned (plan P1-4) | Fewer full re-reads | Low–Medium |
| Rate limiting off the database for low-stakes endpoints | Partially optimized | src/lib/auth/rate-limit.ts:11; src/app/api/catalog/suggestions/route.ts:13; src/app/api/staff/*/route.ts | one upsert per call | Medium | In-memory limiter for suggestions + staff polls | −1 write per call | Low |
| Projection + `lean()` on dashboard orders | Not implemented | src/app/admin/page.tsx:89 | 50 full orders per load, every 2 min | Medium | `.select(columns).lean()` | Smaller staff transfer | Low |
| Orders `{orderStatus:1, createdAt:-1}` | Requires runtime verification | src/lib/commerce/models.ts:224-235; src/app/api/staff/new-orders/route.ts:39 | no matching index; `explain` not run | Medium | Add after `explain` shows COLLSCAN | Scans stop growing | Low |
| Orders `{createdAt:-1}` | Requires runtime verification | src/app/admin/page.tsx:44-50, 89; src/lib/catalog/related.ts:37-46 | no index for date ranges | Medium | Add after `explain` | Same | Low |
| User read once per signed-in request | Partially optimized | src/lib/auth/session.ts:15-16 | getSession joins user, then `User.findOne` full doc | Low | Project fields + `lean()` | −1 read / smaller | Low |
| "Popular" aggregation cost | Partially optimized | src/lib/catalog/related.ts:11, 37-46 | 180 days unwound per copy per minute | Low | Index + 10–30 min cache life | Grows slower | Low |
| Per-request dedupe (`cache()`) | Already optimized | src/lib/auth/session.ts:12; src/lib/catalog/queries.ts:110; src/lib/commerce/service.ts:52 | | — | — | — | — |
| Parallel reads | Already optimized | src/app/layout.tsx:76; src/app/page.tsx:188-207 | `Promise.all` | — | — | — | — |
| Basket read beside the layout reads | Partially optimized | src/app/layout.tsx:91 | runs after the `Promise.all` | Low | Chain after `currentUser()` inside it | −1 round trip | Low |
| Pagination / limits | Already optimized | catalogue 48 at a time; staff tables 50 | | — | — | — | — |
| N+1 queries | Fixed 2026-12-07 | support lists, boards/kits, checkout, basket fill | one query per row before (staff queue about 200 queries, a 12-item basket fill 59 calls), now batched and guarded by `tests/query-counts.integration.test.ts`; crons stay bounded | — | — | — | — |
| Product-card vs product-page payload | Not implemented | src/lib/catalog/queries.ts:113-129 | every product field (description, highlights, specifications, dietaryTags, all photos, bookkeeping) is read and cached for lists that need ~⅙ of it (illustrative synthetic: 1.33 MB → 0.21 MB; real figure needs `$bsonSize` on staging) | High | `.select()` card fields; per-product detail read for the product page (plan P1-3) | Large cut in uncompressed transfer and memory | Medium |
| Sensitive fields to browser | Already optimized | src/lib/db/models.ts:186; src/app/api/catalog/all/route.ts | `costPaise` `select:false` | — | — | — | — |
| Large `skip()` | Not applicable | — | — | — | — | — | — |

## Caching

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| In-memory shop cache with stale-while-refresh | Already optimized (shelf) | src/lib/db/shop-cache.ts | 60 s + 5 min stale | — | — | — | — |
| CDN cache for public catalogue JSON | Already optimized | src/app/api/catalog/all/route.ts:42 | `x-vercel-cache: HIT` measured | — | — | — | — |
| Next.js `use cache` / `unstable_cache` / tags | Evaluated, not adopted | src/app/page.tsx:33 etc.; node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-cache.md | `use cache` needs `cacheComponents` (16 routes are `force-dynamic`) and is per-instance memory on serverless by default; `use cache: remote` and `unstable_cache` bring Vercel cache fees, a network fetch of ~1 MB per read, and `revalidatePath("/", "layout")` (17 calls) soft-tags would expire entries on edits | — | Keep in-memory cache with per-domain versions; revisit if instances multiply | — | — |
| Redis / Upstash | Not applicable | — | in-memory cache already faster; not the bottleneck | — | Don't add | — | — |
| Private data in shared cache | Already optimized | src/components/header.tsx:75 | per-user keys carry the user id; 30 s | — | — | — | — |
| Client query cache (SWR/TanStack) | Not applicable | — | not installed; not needed | — | — | — | — |

## Backend / API

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| Server components calling own API over HTTP | Already optimized | — | none found | — | — | — | — |
| DB work in middleware | Not applicable | — | no middleware/proxy | — | — | — | — |
| Layout streaming | Partially optimized | src/app/layout.tsx:76-91 | whole page waits for layout reads | Medium | After F1, consider `<Suspense>` for header extras only if TTFB still > target | −TTFB tail | Medium |
| Staff polling | Narrowed 2026-12-02 | src/components/order-alerts.tsx:12 | only the opt-in new-order sound polls (20 s); counts load on page change; dashboard auto-refresh removed | Low | — | — | Low |
| Timers/listeners cleanup | Already optimized | components reviewed | all `setInterval`/listeners removed on unmount | — | — | — | — |
| Unbounded memory caches | Already optimized | src/lib/db/shop-cache.ts:58 | capped at 2,000 entries | — | — | — | — |
| Per-minute performance summary + connection/heartbeat events | Not implemented | src/lib/db/connect.ts:29-54 | `db.*` events exist on dev only; no connection-setup time, no server-selection/heartbeat events, no cache hit/miss/refresh counters, no payload sizes | High | `perf.minute` line per instance per minute, key prefixes only, `PERF_LOG=off` switch (plan P0-2) | Tells the stall causes apart | Low–Medium |
| Server-Timing headers | Not implemented | — | — | Low | Skip unless Vercel Observability + `perf.minute` leave a gap | — | Low |

## Frontend / media

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| Cloudinary `f_auto,q_auto,w_` | Already optimized | src/lib/image-loader.ts:32-35 | 74/80 catalogue images | — | — | — | — |
| Double optimisation (Vercel + Cloudinary) | Already optimized | next.config.ts:10 | custom loader, no Vercel image service | — | — | — | — |
| `srcset` width list | Partially optimized | next.config.ts:10 | 16 widths per image, `/catalog` 359 KB raw HTML | Medium | Set `images.deviceSizes`/`imageSizes` | −30–50% raw HTML on lists | Low |
| Lazy images / LCP priority | Already optimized | product cards `loading="lazy"`; gallery `fetchPriority="high"` | tests/e2e/load-priority.spec.ts | — | — | — | — |
| Render-blocking CSS size | Not implemented | src/app/layout.tsx:3-7; src/app/globals.css (289 KB) | 234 KB / 45 KB gzip on every page | Medium | Coverage audit, remove dead rules, staff.css to staff layouts | Faster first paint on phones | Medium |
| JS bundle size | Requires runtime verification | 86 client components | 726 KB raw / 231 KB gzip on `/catalog` | Medium | Bundle analysis on a production build | TBD | Medium |
| Search debounce + cancellation | Already optimized | src/components/smart-search.tsx:133-153 | 100 ms + `AbortController` | — | — | — | — |
| Third-party scripts | Already optimized | src/components/analytics.tsx | GA `lazyOnload`, off for staff | — | — | — | — |
| Fonts | Already optimized | src/app/layout.tsx:29-34 | one variable woff2, `swap`; Mukta removed | Low | Remove unused `@fontsource/mukta` from package.json | Tidier deps | Low |
| Catalogue JSON size | Partially optimized | src/app/api/catalog/all/route.ts | 87 KB gzip / 442 KB raw, 599 products | Low | Revisit past ~1,500 products | — | Medium |
| Field Web Vitals | Not implemented | src/components/analytics.tsx | no INP/LCP/CLS field data; `next/web-vitals` `useReportWebVitals` is built in | High (moved to P0-5) | Send `web_vitals` events through the existing queued `gtag`, shoppers only, cleaned page address | Real p75 baseline before any frontend change | Low |

## Infrastructure

| Optimization | Status | File path | Evidence | Severity | Recommended fix | Expected impact | Complexity |
|---|---|---|---|---|---|---|---|
| App and DB in the same region | Already optimized | vercel.json:3 | bom1 + ap-south-1 | — | — | — | — |
| Atlas weekly transfer under limit | Incorrectly implemented (over limit) | — | ~19 GB/week vs 10 (1 Dec screenshot) | Critical | Code fixes above; re-check chart | Ends throttling (expected) | — |
| Atlas tier sufficient | Requires runtime verification | — | M0: 100 ops/s, 10 GB/week; ~13 ops per signed-in page (24 Oct measurement) | High | **Atlas Flex ($8–$30/month, unlimited transfer, up to 500 ops/s, 500 connections)** after 24–48 h of logs from the connection fix, sooner if Atlas shows throttling (plan P0-4) | Removes transfer cap, 5× ops headroom | Low |
| Cold starts | Already optimized (mild) | — | 0.6–0.9 s after 6–20 min idle (28 Nov) | — | — | — | — |
| Hourly cron cost | Already optimized | vercel.json; src/app/api/cron/[job]/route.ts | bounded jobs | — | — | — | — |
