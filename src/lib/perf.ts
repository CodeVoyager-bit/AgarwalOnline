import { log } from "./logger";

/**
 * What tells the next slow page's cause apart, without a timer or a log line per request.
 *
 * Every server copy keeps a few counters in memory and writes ONE `perf.minute` line when the first
 * thing after a minute happens (a command, a page, a cache read). There is no setInterval, so nothing
 * here keeps a Vercel copy awake or runs while it sleeps; a quiet copy writes nothing. Rare events
 * (a failed or very slow command, a pool cleared, a heartbeat that failed) get a line of their own,
 * at most MAX_LINES a minute per copy; what is left out is counted in `suppressed`.
 *
 * Only names and numbers are recorded: command names, collection names, millisecond counts, byte
 * counts and cache key prefixes (the part before the first ":", so a person's id never appears).
 * Never a query, a filter, a document or an address. `PERF_LOG=off` switches the summaries and
 * page timing off; the older `db.*` lines stay. `DB_SLOW_MS` moves the "slow" line (default 2000).
 *
 * Reading the `perf.minute` line (the same table is in docs/PERFORMANCE-LOGS.md):
 *  - db.slowLarge slow in step with its kb, db.slowSmall near 0, sdam.hbMaxMs normal -> the link's
 *    speed (free-tier network throttling, or a payload that is too big)
 *  - db.slowSmall high, sdam normal -> the cluster is slow to run commands (queueing, operations cap)
 *  - db.failed.timeout, pool.closed.error, pool.cleared -> dead pooled connections
 *  - pool.readyMaxMs high -> setting up a connection (DNS, TLS, login) is slow
 *  - pool.maxWaitMs high with pool.peakInUse = the pool size -> the pool is too small for the load
 *  - sdam.hbFailed, sdam.unknown or sdam.waiting -> choosing a server stalled
 *  - uptimeS small, pages.cold -> a cold start; pages.avgMs well above pages.avgDbMs -> the app
 *    itself (rendering, CPU), not the database
 */
const OFF = process.env.PERF_LOG === "off";
export const SLOW_MS = Number(process.env.DB_SLOW_MS) || 2000;
/** A command this slow is worth sorting by the size of its reply. */
const NOTABLE_MS = 200;
const LARGE_BYTES = 16 * 1024;
const SLOW_PAGE_MS = 2000;
const WINDOW_MS = 60_000;
const MAX_LINES = 20;

type CacheCounts = { hit: number; stale: number; miss: number; read: number; readMs: number; bytes: number };
const fresh = (now: number, busy: number, inUse: number) => ({
  from: now,
  lines: 0,
  suppressed: 0,
  busy0: busy,
  pages: 0, coldPages: 0, pageMs: 0, pageMax: 0, pageDbMs: 0, pageCmds: 0, pageBuckets: [0, 0, 0, 0],
  cmds: 0, cmdMs: 0, cmdMax: 0, slowSmall: 0, slowLarge: 0, slowLargeMs: 0, slowLargeBytes: 0,
  failed: { timeout: 0, network: 0, server: 0, other: 0 } as Record<string, number>,
  expected: 0,
  collections: new Map<string, { n: number; ms: number }>(),
  created: 0, readyMs: 0, readyMax: 0, cleared: 0, noConn: 0, maxWait: 0, peakInUse: inUse,
  closed: {} as Record<string, number>,
  hb: 0, hbMs: 0, hbMax: 0, hbFailed: 0, unknown: 0, waiting: 0,
  cache: new Map<string, CacheCounts>(),
});

// on globalThis, like the database client: a dev hot reload keeps one set of counters
const global = globalThis as typeof globalThis & {
  perfState?: {
    w: ReturnType<typeof fresh>;
    bootAt: number;
    pagesServed: number;
    cmdsTotal: number;
    inFlight: number;
    busySince: number;
    busyTotal: number;
    inUse: number;
  };
};
const state = (global.perfState ??= {
  w: fresh(Date.now(), 0, 0),
  bootAt: Date.now() - Math.round(process.uptime() * 1000),
  pagesServed: 0,
  cmdsTotal: 0,
  inFlight: 0,
  busySince: 0,
  busyTotal: 0,
  inUse: 0,
});

/** Milliseconds, so far, with at least one command in flight (parallel commands count once). */
const busyNow = () => state.busyTotal + (state.inFlight > 0 ? performance.now() - state.busySince : 0);
const keyPrefix = (key: string) => key.split(":")[0].slice(0, 40);
const avg = (sum: number, n: number) => (n ? Math.round(sum / n) : 0);

/** A line of its own for something rare; past MAX_LINES in a minute they are only counted. */
function event(level: "info" | "warn", name: string, details: Record<string, unknown>) {
  const w = state.w;
  if (w.lines >= MAX_LINES) {
    w.suppressed++;
    return;
  }
  w.lines++;
  log(level, name, details);
}

function summary(now: number) {
  const w = state.w;
  const top = [...w.collections].sort((a, b) => b[1].ms - a[1].ms).slice(0, 5).map(([c, v]) => ({ c, n: v.n, ms: Math.round(v.ms) }));
  const cache: Record<string, { hit: number; stale: number; miss: number; read: number; readMs: number; kb: number }> = {};
  for (const [prefix, v] of w.cache) cache[prefix] = { hit: v.hit, stale: v.stale, miss: v.miss, read: v.read, readMs: Math.round(v.readMs), kb: Math.round(v.bytes / 1024) };
  return {
    windowS: Math.round((now - w.from) / 1000),
    uptimeS: Math.round((now - state.bootAt) / 1000),
    pages: {
      n: w.pages, cold: w.coldPages, avgMs: avg(w.pageMs, w.pages), maxMs: Math.round(w.pageMax),
      avgDbMs: avg(w.pageDbMs, w.pages), avgCmds: avg(w.pageCmds * 10, w.pages) / 10,
      under300: w.pageBuckets[0], under1000: w.pageBuckets[1], under3000: w.pageBuckets[2], over3000: w.pageBuckets[3],
    },
    db: {
      cmds: w.cmds, avgMs: avg(w.cmdMs, w.cmds), maxMs: Math.round(w.cmdMax), busyMs: Math.round(busyNow() - w.busy0),
      slowSmall: w.slowSmall,
      slowLarge: { n: w.slowLarge, ms: Math.round(w.slowLargeMs), kb: Math.round(w.slowLargeBytes / 1024) },
      failed: w.failed, expected: w.expected, top,
    },
    pool: {
      created: w.created, readyAvgMs: avg(w.readyMs, w.created), readyMaxMs: Math.round(w.readyMax),
      closed: w.closed, cleared: w.cleared, peakInUse: w.peakInUse, maxWaitMs: Math.round(w.maxWait), noConn: w.noConn,
    },
    sdam: { hb: w.hb, hbAvgMs: avg(w.hbMs, w.hb), hbMaxMs: Math.round(w.hbMax), hbFailed: w.hbFailed, unknown: w.unknown, waiting: w.waiting },
    cache,
    suppressed: w.suppressed,
  };
}

function active() {
  const w = state.w;
  return w.pages + w.cmds + w.created + w.hb + w.cache.size + w.hbFailed + w.cleared > 0;
}

/** Writes the summary of the window so far (only if anything happened in it) and starts a new window. */
function flush(now = Date.now()) {
  const w = state.w;
  if (!OFF && active()) log("info", "perf.minute", summary(now));
  state.w = fresh(now, busyNow(), state.inUse);
  return w;
}

/** Called by everything that records something: closes the window once it is a minute old. */
function tick() {
  const now = Date.now();
  if (now - state.w.from >= WINDOW_MS) flush(now);
}

export const perf = {
  /** Why a server copy started, once: how long after its process began, and where. */
  instanceStart() {
    log("info", "perf.instance-start", {
      bootMs: Math.round(process.uptime() * 1000),
      region: process.env.VERCEL_REGION ?? process.env.APP_REGION,
      node: process.version,
    });
  },
  /** The first connection to the database from this copy: server choice, secure handshake and login. */
  connected(ms: number) {
    event("info", "db.connected", { ms: Math.round(ms), uptimeS: Math.round(process.uptime()) });
  },

  // --- commands ---
  commandStarted() {
    if (state.inFlight++ === 0) state.busySince = performance.now();
  },
  commandEnded() {
    if (state.inFlight > 0 && --state.inFlight === 0) state.busyTotal += performance.now() - state.busySince;
  },
  /** A command that finished: its collection, how long it took and, when worth knowing, how big its reply was. */
  command(collection: string | undefined, ms: number, bytes?: number) {
    tick();
    const w = state.w;
    state.cmdsTotal++;
    w.cmds++;
    w.cmdMs += ms;
    w.cmdMax = Math.max(w.cmdMax, ms);
    const c = w.collections.get(collection ?? "?") ?? { n: 0, ms: 0 };
    c.n++;
    c.ms += ms;
    if (w.collections.size < 100) w.collections.set(collection ?? "?", c);
    if (ms >= NOTABLE_MS) {
      if (bytes !== undefined && bytes >= LARGE_BYTES) {
        w.slowLarge++;
        w.slowLargeMs += ms;
        w.slowLargeBytes += bytes;
      } else w.slowSmall++;
    }
  },
  /** A command that failed. Duplicate-key and write-conflict answers are the code's own guards, so they are only counted. */
  commandFailed(failure: { name?: string; code?: unknown }, ms: number): { expected: boolean; kind: string } {
    tick();
    const w = state.w;
    state.cmdsTotal++;
    const name = failure.name ?? "";
    const expected = name === "MongoServerError" && (failure.code === 11000 || failure.code === 112);
    const kind = name === "MongoServerError" ? "server" : /Timeout/.test(name) || ms >= 14_000 ? "timeout" : /Network|Pool|Topology|ServerSelection/.test(name) ? "network" : "other";
    if (expected) w.expected++;
    else w.failed[kind]++;
    return { expected, kind };
  },

  // --- pool and servers ---
  connectionReady(ms: number) {
    tick();
    const w = state.w;
    w.created++;
    w.readyMs += ms;
    w.readyMax = Math.max(w.readyMax, ms);
  },
  connectionClosed(reason: string) {
    tick();
    state.w.closed[reason] = (state.w.closed[reason] ?? 0) + 1;
  },
  poolCleared() {
    tick();
    state.w.cleared++;
    event("warn", "db.pool-cleared", { uptimeS: Math.round(process.uptime()) });
  },
  checkedOut(waitMs: number) {
    const w = state.w;
    state.inUse++;
    w.peakInUse = Math.max(w.peakInUse, state.inUse);
    w.maxWait = Math.max(w.maxWait, waitMs);
  },
  checkedIn() {
    if (state.inUse > 0) state.inUse--;
  },
  checkOutFailed() {
    state.w.noConn++;
  },
  heartbeat(ms: number, failed: boolean) {
    const w = state.w;
    if (failed) w.hbFailed++;
    else {
      w.hb++;
      w.hbMs += ms;
      w.hbMax = Math.max(w.hbMax, ms);
    }
  },
  serverUnknown() {
    state.w.unknown++;
  },
  /** The driver is waiting for a server to choose (its own "waiting for suitable server" notice). */
  waitingForServer(operation: string) {
    // opening the first connection always waits for a server: `db.connected` times that
    if (operation === "handshake") return;
    tick();
    state.w.waiting++;
    event("warn", "db.waiting-server", { operation: operation.slice(0, 40) });
  },

  // --- pages ---
  /**
   * Starts timing a page; returns what to run when its response has been sent (`after()` in the root
   * layout), or null when switched off. Page time runs from the layout starting to the response
   * ending, so it includes streaming. The database share is the time at least one command was in
   * flight on this copy meanwhile: under several visitors at once it can include their commands too.
   * The root layout does not run again on a client-side navigation, so those pages are not counted
   * here (their commands still are, above).
   */
  page(): (() => void) | null {
    if (OFF) return null;
    const t0 = performance.now();
    const busy0 = busyNow();
    const cmds0 = state.cmdsTotal;
    const cold = state.pagesServed++ === 0;
    return () => {
      tick();
      const w = state.w;
      const ms = performance.now() - t0;
      const dbMs = Math.min(ms, busyNow() - busy0);
      const cmds = state.cmdsTotal - cmds0;
      w.pages++;
      if (cold) w.coldPages++;
      w.pageMs += ms;
      w.pageMax = Math.max(w.pageMax, ms);
      w.pageDbMs += dbMs;
      w.pageCmds += cmds;
      w.pageBuckets[ms < 300 ? 0 : ms < 1000 ? 1 : ms < 3000 ? 2 : 3]++;
      if (ms >= SLOW_PAGE_MS)
        event("warn", "perf.slow-page", {
          ms: Math.round(ms), dbMs: Math.round(dbMs), appMs: Math.round(ms - dbMs), cmds, cold, uptimeS: Math.round((Date.now() - state.bootAt) / 1000),
        });
    };
  },

  // --- shop cache ---
  cache(key: string, kind: "hit" | "stale" | "miss") {
    if (OFF) return;
    tick();
    cacheOf(key)[kind]++;
  },
  /** A cache entry was read again: how long it took and how big the answer is (BSON bytes, before compression). */
  cacheRead(key: string, ms: number, bytes?: number) {
    if (OFF) return;
    const c = cacheOf(key);
    c.read++;
    c.readMs += ms;
    c.bytes += bytes ?? 0;
  },

  /** For tests and for ending a window by hand. */
  flush,
  snapshot: () => summary(Date.now()),
};

function cacheOf(key: string): CacheCounts {
  const prefix = keyPrefix(key);
  const w = state.w;
  let c = w.cache.get(prefix);
  if (!c) {
    c = { hit: 0, stale: 0, miss: 0, read: 0, readMs: 0, bytes: 0 };
    if (w.cache.size < 50) w.cache.set(prefix, c);
  }
  return c;
}

/** The driver's structured log (server selection only, at "info"): it writes here when it has to wait for a server. */
export const serverSelectionLog = {
  write(entry: object) {
    try {
      const { message, operation } = (entry ?? {}) as { message?: unknown; operation?: unknown };
      // only that notice: if someone switches the driver's own logging on for debugging, the rest passes by
      if (!String(message ?? "").startsWith("Waiting for suitable server")) return;
      perf.waitingForServer(String(operation ?? ""));
    } catch {
      // logging must never break a query
    }
  },
};

/** BSON size of what a cache read returned: about what crossed the network before compression. */
export function bsonBytes(size: (doc: Record<string, unknown>) => number, value: unknown): number | undefined {
  try {
    return typeof value === "object" && value ? size({ v: value }) : undefined;
  } catch {
    return undefined;
  }
}

export { event as perfEvent };
