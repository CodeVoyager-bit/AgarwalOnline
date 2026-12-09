# Reading the performance logs

Where: Vercel → the project → **Logs** (Runtime Logs), search for `perf.` or `db.`. Each line is JSON: `{at, level, event, details}`.
Nothing here is a timer: a server copy writes `perf.minute` only when something happens after its minute is up, so a sleeping copy writes nothing and no copy is kept awake for it.
Only names and numbers are logged (command and collection names, milliseconds, byte counts, cache key prefixes). No queries, documents, addresses or ids.

## Lines

| Event | When | Key fields |
|---|---|---|
| `perf.instance-start` | a server copy starts | `bootMs`, `region` |
| `db.connected` | first connection from a copy opened | `ms` (server choice + secure handshake + login) |
| `perf.minute` | first event after a minute of activity | see below |
| `perf.slow-page` | a page took 2 s or more | `ms`, `dbMs` (time a command was in flight), `appMs` (rest), `cmds`, `cold`, `uptimeS` |
| `db.slow` | a command took `DB_SLOW_MS` (2000) or more | `command`, `collection`, `ms`, `bytes` (reply size) |
| `db.failed` | a command failed (except duplicate-key / write-conflict, only counted) | `reason`, `errno`, `ms` |
| `db.slow-connect` | opening a connection took 2 s or more | `ms` |
| `db.slow-connection` / `db.no-connection` | waited 2 s or more for a pooled connection / none came | `ms`, `reason` |
| `db.pool-cleared` | the driver dropped the whole pool after a network error | |
| `db.heartbeat-failed` / `db.server-unknown` | the monitor could not reach the cluster | `ms`, `reason` |
| `db.waiting-server` | the driver had to wait for a server to choose (not the normal first connect) | `operation` |

At most 20 of these event lines a minute per copy; `suppressed` in the next `perf.minute` counts the rest.
`PERF_LOG=off` (Vercel environment variable) switches `perf.minute`, `perf.slow-page` and cache counting off; `DB_SLOW_MS` moves the "slow" threshold.

## `perf.minute` fields

- `windowS`, `uptimeS`: length of the window, age of the copy (a small `uptimeS` is a cold start).
- `pages`: `n`, `cold`, `avgMs`, `maxMs`, `avgDbMs`, `avgCmds`, and counts under 300 ms / 1 s / 3 s / over. Counts document loads only: the root layout does not run again on a client-side navigation (Vercel's own request logs cover those).
- `db`: `cmds`, `avgMs`, `maxMs`, `busyMs` (time any command was in flight), `slowSmall` (commands over 200 ms with a reply under 16 KB), `slowLarge` (`n`, `ms`, `kb`: over 200 ms with a bigger reply), `failed` by kind (`timeout`, `network`, `server`, `other`), `expected`, `top` (five busiest collections).
- `pool`: connections `created`, `readyAvgMs`/`readyMaxMs`, `closed` by reason (`idle`, `error`, `stale`, `poolClosed`), `cleared`, `peakInUse`, `maxWaitMs`, `noConn`.
- `sdam`: heartbeat round trips `hb`/`hbAvgMs`/`hbMaxMs`, `hbFailed`, `unknown`, `waiting`.
- `cache`: per key prefix `hit`, `stale`, `miss`, `read`, `readMs`, `kb` (BSON bytes of what the reads returned, before compression).

## Which pattern means what

| Pattern | Points to |
|---|---|
| `slowLarge` slow in proportion to its `kb`, `slowSmall` ≈ 0, `hbMaxMs` normal | the link's speed: free-tier network throttling, or payloads that are too big |
| `slowSmall` high, `hbMaxMs` normal | the cluster is slow to run commands (queueing, the operations cap) |
| `failed.timeout`, `closed.error`, `cleared`, `db.pool-cleared` | pooled connections that died (idle over a Vercel sleep) |
| `readyMaxMs` high, `db.slow-connect` | setting up a connection (DNS, TLS, login) is slow |
| `maxWaitMs` high with `peakInUse` = the pool size (5) | the pool is too small for the load |
| `hbFailed`, `unknown`, `db.waiting-server` | choosing a server stalled |
| `perf.slow-page` with `dbMs` small, `appMs` large | the app itself (rendering, CPU, a cold copy), not the database |
| `perf.slow-page` with `cold: true` or small `uptimeS` | a cold start |

`dbMs` is time with at least one command in flight on that copy: with several visitors at once it can include their commands.

## After a release: what to compare with PERFORMANCE_BASELINE

- Database transfer: `cache.shelf.kb` and `cache.stock.kb` times `read` per hour per copy, and Atlas → Metrics → Network (Bytes Out).
- Connections: `pool.created`, `peakInUse`, Atlas → Metrics → Connections.
- Cold starts: `perf.instance-start` lines per hour, `pages.cold`.
- Cache behaviour: `hit` / `stale` / `miss` / `read` per prefix.
- Latency: `pages.avg/max/under…`, `perf.slow-page` count, plus Vercel's request durations.
