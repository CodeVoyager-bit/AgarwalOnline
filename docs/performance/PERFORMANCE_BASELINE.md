# Performance baseline

All "today" numbers were measured on **2 December 2026, ~14:25–14:40 IST**, against the **live site** (`https://agarwalonline.in`, `upstream/main` `f31db38`) from a Mac on a home connection in India, with `curl` as a guest. In total fewer than 120 GET requests, spaced seconds apart: no load test, no sign-in, no basket or order writes. Nothing was measured against Atlas directly.

## 1. Method

```bash
curl -s -o /dev/null --compressed -A "Mozilla/5.0 (perf-audit)" \
  -w "ttfb=%{time_starttransfer} total=%{time_total} size=%{size_download}\n" https://agarwalonline.in/
```

- `ttfb` = time to first byte (includes DNS/TLS on a fresh connection: DNS 0.003–0.15 s, TLS ≤ 0.27 s).
- Page sizes: compressed (`--compressed`) and raw. JS/CSS sizes: each chunk referenced by the live `/catalog` HTML, fetched raw and gzip.
- Gap experiments: same URL repeated with a fixed pause between requests, to see the effect of the 5-second stock cache.

## 2. Server response times (measured today)

### 2.1 First four requests of the session

| URL | TTFB | Size (gzip) | `x-vercel-cache` |
|---|---|---|---|
| `/` | **14.45 s** | 42 KB | MISS (dynamic) |
| `/catalog` | 1.31 s | 37 KB | MISS (dynamic) |
| `/api/catalog/all` | **14.95 s** | 87 KB | MISS |
| `/robots.txt` | 0.24 s | — | MISS |

### 2.2 Warm, 8 rounds of three URLs, ~3 s apart (24 requests)

| URL | n | TTFB min | median | max |
|---|---|---|---|---|
| `/` | 8 | 1.06 s | 1.13 s | 1.41 s |
| `/catalog` | 8 | 0.36 s | 0.39 s | 0.45 s |
| `/api/catalog/all` (CDN HIT) | 8 | 0.19 s | 0.21 s | 0.32 s |

### 2.3 Gap experiment (the 5-second stock copy)

| URL | Pause between requests | TTFB values |
|---|---|---|
| `/` | 2 s | 1.20, **0.35**, 1.10, **0.29**, 1.14, **0.40**, 1.06 |
| `/` | 8 s | 1.10, 1.07, 1.20, 1.13, 1.28, 1.32 |
| `/p/team` (shows no stock) | 2 s | **0.31, 0.33**, 1.02, **0.31**, 1.08, **0.29** |
| `/p/team` | 8 s | 1.03, 1.11, 1.00, 1.08 |
| `/serviceability` | ~1 s after another page | 0.24–0.26 (3/3) |
| `/` sent as an RSC request right after another | — | 0.26–0.31 (3/3) |

Reading: a request that finds the server's stock copy younger than 5 s returns in ~0.3 s; one that finds it older waits ~0.7–1.0 s more. With a 2 s pause (≈2.3–3.4 s between request starts) every other request crosses the 5 s line; with 8 s every request does. `/p/team` behaves the same, so the wait is in the shared layout, not the page. Requests may land on different server copies, which explains the occasional exception.

## 3. Page weight (measured today)

| Item | Raw | Gzip |
|---|---|---|
| `/` HTML | 373 KB | 42 KB |
| — of which RSC (flight) payload | 197 KB | — |
| — of which image `srcset` text | 36 KB (45 images) | — |
| `/` RSC request (client navigation) | 172 KB | — |
| `/catalog` HTML | 359 KB | 37 KB |
| — images on the page | 80 (74 Cloudinary, 6 Unsplash), all with 16 `srcset` widths | — |
| `/api/catalog/all` (599 products, 896 packs, 35 shelves) | 442 KB | 87 KB |
| CSS on `/catalog` (3 files) | 234 KB + 48 KB + 0.5 KB | 45 KB + 9.6 KB + 0.5 KB |
| JS on `/catalog` (13 files) | 726 KB | 231 KB (largest file 234 KB raw / 74 KB gzip) |

## 4. Earlier measurements (other sessions; methods in their notes)

| Date | What | Result |
|---|---|---|
| 11 Oct | Live, guests, before the shop cache | 10 shoppers p50 0.15 s; 100 shoppers p50 3–5 s, 2% timeouts (Atlas 100 ops/s cap) |
| 24 Oct | Live, guests, shop cache on, stepped 1 min each | 100 → p50 0.10 s, p95 0.26 s; 200 → p95 2.6 s; 500 → p95 8.7 s; 1,000 → 98% errors + 5-minute outage (M0 500-connection cap; pool now 5) |
| 24 Oct | Local production copy, full journeys | guest page 0–3 db ops; signed-in page ~13; purchase journey ~250–270 |
| 12 Nov | Live, idle gaps | 600 s idle → 3.57 s first byte; ≤ 300 s idle → 0.5–0.8 s |
| 17 Nov | Live home, throttled 4G phone profile | first paint 3.4 s, main CSS done 2.8 s, LCP 4.6 s (the heading text) |
| 28 Nov | Live, idle gaps 6–20 min | 0.64–0.85 s first page; cold starts mild |
| 1 Dec | Live, guest pages | 16 of 203 loads 5.6–15.4 s; 9 of 423 loads 10–30 s; static files never slow |
| 1 Dec | One catalogue read, local | 933 KB uncompressed → 176 KB with zlib |
| 1 Dec | Atlas Network chart (user's screenshot) | ~31 KB/s out ≈ 19 GB/week (M0 allows 10 GB / 7 days); ops ~1–3/s |

## 5. Against the targets

| Target | Now | Verdict |
|---|---|---|
| Warm read API < 300 ms | `/api/catalog/all` 0.19–0.32 s (CDN); dynamic pages 0.3–1.4 s | Pages miss it mostly because of F1 |
| API p95 < 500 ms | Pages: p95 > 1.3 s, plus 14–15 s outliers | Miss |
| Simple indexed query < 50 ms | Not measurable without `db.slow` logs/`explain` | Unverified |
| LCP ≤ 2.5 s (phone) | 4.6 s on throttled 4G (17 Nov, lab) | Miss on slow phones; needs field data |
| INP ≤ 200 ms | No field data | Unverified (GA4 doesn't collect Web Vitals here; Vercel Speed Insights not enabled) |
| CLS ≤ 0.1 | Images use `fill` in sized boxes; no measurement | Unverified |
| Error rate < 1% | 0 HTTP errors today (58 requests) | OK at this load |

Adjustments for this shop: TTFB from Mumbai to a Mumbai function is realistically 0.15–0.3 s for a dynamic page; a 300 ms page target is achievable once F1 is fixed. LCP on low-end Android on slow 4G will stay above 2.5 s until CSS/JS weight (F9, F10) is reduced; a field target of p75 ≤ 2.5 s on the shop's real visitors is the one to track.

## 6. What could not be measured, and how to get it

| Missing | Needs | How |
|---|---|---|
| Per-request server duration, cold-start flag, region | Vercel dashboard | Project → Logs / Observability (Pro), filter `/` and `/catalog` |
| Which stalls are dead connections vs slow network | `3e61ae9` live | Search Vercel logs for `db.slow`, `db.failed`, `db.slow-connection`, `db.no-connection` |
| Atlas transfer, throttling, opcounters, connections | Atlas dashboard | Cluster0 → Metrics (see DATABASE_OPTIMIZATION.md §5) |
| Collection sizes, `explain` plans | mongosh read access | DATABASE_OPTIMIZATION.md §3.3 |
| Bundle composition | production build + analyzer | `npx next build` locally into a separate folder, then Next's bundle analysis |
| Field LCP/INP/CLS | real-user data | Vercel Speed Insights (paid add-on on Pro) or `web-vitals` sent to the existing GA4 tag |
| Signed-in and staff page timings | a test account | the project's Playwright with a staff test account on a staging copy |

## 6b. Revision 2: before/after acceptance numbers

Every change below is measured with the same probe (§2.2 and §2.3: at most 60 guest GETs, spaced) plus the new `perf.minute` log line and the Atlas charts. Targets are for this shop's real traffic, not generic.

| Change | Measure | Today | Target |
|---|---|---|---|
| Layout off stock + stock stale-while-refresh (`e9d4def`) | `/`, `/p/team`, `/serviceability` TTFB at 8 s gaps | ~1.1 s | p50 ≤ 0.4 s, p95 ≤ 0.7 s |
| Connection fix (`3e61ae9`) | requests over 3 s in 200 spaced guest GETs over a day; `db.failed` timeouts per day | 16 of 203 over 5 s (1 Dec) | 0 over 3 s, or each one explained by a `db.*` line |
| Per-domain cache versions | catalogue refreshes per instance per hour | up to 60 | ≤ 4 plus one per real catalogue edit |
| Card/detail split | uncompressed bytes per catalogue refresh (`$bsonSize` on staging, then `perf.minute`) | ~0.93 MB (1 Dec) | measured on staging, then agreed |
| All of the above | Atlas Bytes Out per 7 days; Opcounters peak | ~19 GB/week; ops 1–3/s average | well under 10 GB/week on any tier; peak ops under 50% of the tier limit |
| Web vitals (field, `next/web-vitals` → GA4) | p75 LCP / INP / CLS per page type, phones | none | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1; the baseline week sets the starting point |
| Vercel cost of `attachDatabasePool` | function duration / GB-hours week on week | n/a | rise ≤ 10% |

Not measurable from here: total request duration and cold-start rate per request (Vercel Observability, dashboard), Atlas charts (dashboard), field vitals (after P0-5 ships), signed-in and staff timings (need a test account on staging).

## 7. Load-testing strategy (staging only — never against the live site)

**Environment:** a Vercel **preview deployment** pointed at its **own Atlas cluster** — not `agarwal`, and **not `agarwal_dev` on the production cluster either**: an earlier session's note says previews use that database on the same cluster as production (**unverified**: check Vercel → Settings → Environment Variables → Preview), and if so a load test there would consume production's operations, connections and (on M0) transfer. Load it with the public catalogue collections only (products, packs, inventory, categories, areas, non-secret settings, synonyms, providers); users, orders, addresses and sessions are synthetic. Copying the catalogue is a one-time read of a few MB and needs your approval. Production build only (`next build && next start` locally is acceptable for CPU profiling, but it won't show Vercel/Atlas behaviour). No real SMS/email: `MOCK_OTP`-style test settings on the staging database only, never on live.

**Scenarios** (think time 3–8 s, 1 min ramp, 5 min sustained per step):
1. Guest browse: `/` → `/catalog` → shelf → product → search suggestions (typed) → `/cart`.
2. Signed-in shopper (pre-created test accounts, sessions from Playwright sign-ins): browse + add/remove basket lines + checkout with COD on the staging data.
3. Staff: one dashboard tab with the 20 s/60 s polls open, plus a product edit every few minutes (exercises cache invalidation).

**Steps:** 1, 10, 25, 50, 100 concurrent virtual users. Cold vs warm: run each step once after 15 min idle (cold) and once immediately after (warm).

**Measure:** p50/p95/p99 TTFB per route, requests/s, error rate (client side); Atlas opcounters, connections, Network bytes out (Atlas metrics on the staging cluster); Vercel function duration and memory (Vercel Observability); Lighthouse (mobile, throttled) on `/`, `/catalog`, a product page for LCP/CLS/TBT; Chrome Performance panel on a mid-range Android profile for INP on add-to-basket and search typing.

**Tools:** k6 is not installed; the project's own Node + Playwright are enough (earlier sessions used Node `fetch` loops for HTTP steps and Playwright for sign-ins). Keep scripts outside the repo or under `scripts/load/` if they should be kept.

**Before/after for this plan (cheap, safe, live):** repeat §2.2 and §2.3 exactly (≤ 60 guest GETs) after each P0/P1 step; success = `/` and `/p/team` ≤ 0.4 s at 8 s gaps, no request > 3 s in 200 spaced requests over a day, Atlas Network < 16 KB/s average a week later.
