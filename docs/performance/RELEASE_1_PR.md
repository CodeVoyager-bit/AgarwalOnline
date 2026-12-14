# Pull request text: `release/perf-instrumentation` → `main`

**Open it here:** https://github.com/Shriram-Traders/AgarwalOnline/compare/main...release/perf-instrumentation?expand=1

(This replaces the earlier `release/db-stability` and `release/stock-layout` branches. Those were cut before PR #67 merged `dev` into `main`, and now conflict with it; their content is in here, rebased onto `main` at `816ad8b`.)

**Title:** Say what slows a page down: one log line a minute per server copy, stock freshness settings, one read at a time

## What this is

Five commits on top of current `main` (`816ad8b`), only these 11 files (`git diff --stat`): `src/lib/perf.ts` (new), `src/lib/db/connect.ts`, `src/lib/db/shop-cache.ts`, `src/lib/catalog/queries.ts`, `src/app/layout.tsx`, `src/instrumentation.ts`, `docs/PERFORMANCE-LOGS.md`, and four test files. No UI, no checkout, no schema, no dependency change.

| # | Commit | What | Revert alone? |
|---|---|---|---|
| 1 | `99747a8` Tell the next slow page's cause apart… | `perf.minute` summary line, pool/heartbeat/server-selection/cold-start/slow-page events, cache counters, `db.slow` carries reply size, `db.failed` carries the error number | yes (revert 2 with it) |
| 2 | `1e7ac28` Document the performance log lines | `docs/PERFORMANCE-LOGS.md`: each line, which pattern points to which cause | yes |
| 3 | `03eca92` Stock freshness is set by STOCK_FRESH_SECONDS and STOCK_STALE_SECONDS | the 5 s / 30 s from `e9d4def` become settings (defaults unchanged) | yes |
| 4 | `b27ae6c` One read of the same data at a time per server copy… | pages that ask while a read of the same key is still going share it (before: each page past the key's time started its own, so a slow database got more reads piled on it); the background refresh is handed to Vercel's `waitUntil` so the copy isn't suspended with it half done | yes |
| 5 | `9d06965` Test that a stale stock count… never sells the last unit twice | test only, with the shop cache ON | yes |

## What the logs tell apart (`docs/PERFORMANCE-LOGS.md` has the full table)

| Cause | Signal |
|---|---|
| Database link throttled | slow commands with big replies (`db.slowLarge`, with `kb`), small ones fine, heartbeats normal |
| Slow command execution | `db.slowSmall` high, heartbeats normal |
| Dead pooled connections | `db.failed.timeout`, `pool.closed.error`, `db.pool-cleared` |
| Connection set-up delay | `pool.readyMaxMs`, `db.slow-connect` |
| Pool exhaustion | `pool.maxWaitMs` with `pool.peakInUse` = 5, `db.slow-connection` |
| Server selection | `sdam.hbFailed`, `sdam.unknown`, `db.waiting-server`, `db.heartbeat-failed` |
| Vercel cold start | `perf.instance-start`, `pages.cold`, `uptimeS`, `perf.slow-page` with `cold: true` |
| App processing | `perf.slow-page` with small `dbMs`, large `appMs` |

Per cache key prefix it also counts hits, stale serves, misses, reads, read time and bytes, so the effect of the next change can be read straight from the logs.

## Light and private

- No timer: the summary is written by the first event after a minute; a sleeping copy writes nothing and nothing here keeps a copy awake.
- At most 20 event lines a minute per copy (the rest counted in `suppressed`); about one 2 KB `perf.minute` line per busy minute per copy.
- Only names and numbers: command and collection names, milliseconds, byte counts, cache key prefixes (before the first `:`, so never a person's id). No queries, filters, documents or addresses; tests check this.
- Cost: 0.05–0.1 µs per recorded call (measured).
- `PERF_LOG=off` switches summaries and page timing off; `DB_SLOW_MS` moves the slow threshold; `STOCK_FRESH_SECONDS` (5) and `STOCK_STALE_SECONDS` (30; 0 = every page waits for a fresh read once the fresh time is over).

## Checkout is not touched, and a stale count can't oversell

Checkout re-reads the pack in its transaction, reserves stock with a conditional update, and picks the coupon with a fresh read plus a conditional claim. New test (`tests/stock-stale-oversell.integration.test.ts`, shop cache on): two buyers of the last unit → exactly one order, the loser is refused, a retry is refused while the page still shows 1 in stock, a cancel gives it back, an owner setting the count to 0 stops sales while the page still shows 1, and putting it back sells once.

## Tests (this branch's head)

- `tsc --noEmit` and `npm run lint`: clean. `npm run build`: succeeds.
- Full suite: **96 files, 644 tests pass** (local test MongoDB).
- Local production copy on the test database, requests 6 s apart for a minute: one `perf.minute` line; stock cache **8 stale serves, 1 miss, 9 background reads in 61 s**; 27 pages, 1 cold, average 36 ms.
- Browser tests (chromium, private database: store, auth, basket, staff-workspace, journey): one failure every time, `staff-workspace` "an admin only finds what they may open", which also fails on untouched `main`. On a loaded machine (load average ~7) three `store` tests failed once each by timeout (chat, board, family) and a different one each run; run together afterwards they pass in 1.1 minutes. The browser suite runs with the shop cache off, so the cache changes here are not exercised by it; the cache-on cases are in `tests/shop-cache-stale.test.ts` and the oversell test.

## Risks

- Page timing uses `after()` in the root layout, once per document load. Client-side navigations don't re-render the root layout, so `pages` counts document loads only; the database counters count everything.
- Joining a read that is already going means a page that arrives while it runs gets its result; with the cache on that read started after the last write emptied the cache, so it is no staler than the page's own read would have been. Off when the cache is off.
- `waitUntil` extends a copy's life only until that one read finishes (bounded by the read's own timeouts, 15 s at most, and the function limit).
- One more log line a minute per busy copy on Vercel (Pro keeps about a day of runtime logs).
- Vercel **Preview** environment settings are unverified (Vercel needs your sign-in): opening this PR creates a preview deployment; check Project → Settings → Environment Variables → Preview before visiting its URL.

## Rollback

Vercel → Deployments → previous production deployment → Instant Rollback; or revert the merge commit; or revert single commits (2 with 1, then 3, 4, 5 are independent). `PERF_LOG=off` and the `STOCK_*` settings need only an environment variable and a redeploy.

## The browser test that fails on `main` too

- `staff-workspace.spec.ts` "an admin only finds what they may open": expects no Setup item, but PIN codes added one (a stale test, not this change).
