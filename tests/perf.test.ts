import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchPool, watchSlowQueries } from "../src/lib/db/connect";
import { shared } from "../src/lib/db/shop-cache";
import { perf, serverSelectionLog } from "../src/lib/perf";

type Line = { event: string; level: string; details: Record<string, unknown> };
let out: string[] = [];
const logged = (): Line[] =>
  out.flatMap((chunk) => chunk.split("\n").filter(Boolean)).map((line) => JSON.parse(line) as Line);
const named = (event: string) => logged().filter((line) => line.event === event);

/** A client that only emits what the driver would, with the shop's watchers on it. */
function watched() {
  const client = new EventEmitter();
  watchSlowQueries(client as never);
  watchPool(client as never);
  let id = 0;
  const run = (commandName: string, command: object, duration: number, reply?: object) => {
    const requestId = ++id;
    client.emit("commandStarted", { requestId, commandName, command });
    client.emit("commandSucceeded", { requestId, commandName, duration, reply });
  };
  const fail = (commandName: string, command: object, duration: number, failure: Error) => {
    const requestId = ++id;
    client.emit("commandStarted", { requestId, commandName, command });
    client.emit("commandFailed", { requestId, commandName, duration, failure });
  };
  return { client, run, fail };
}
const WAITING = "Waiting for suitable server to become available";
const named_ = (name: string, extra: object = {}) => Object.assign(new Error(name), { name, ...extra });

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  perf.flush();
  out = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("what the summary can tell apart", () => {
  it("sorts slow commands by how big their reply was: a slow big reply points at the link, a slow small one at the cluster", () => {
    const { run } = watched();
    run("find", { find: "products" }, 5);
    run("find", { find: "products" }, 900, { cursor: { firstBatch: [{ text: "x".repeat(100_000) }] }, ok: 1 });
    run("find", { find: "users", filter: { phone: "9876543210" } }, 400, { ok: 1 });
    const { db } = perf.snapshot();
    expect(db.cmds).toBe(3);
    expect(db.slowLarge.n).toBe(1);
    expect(db.slowLarge.kb).toBeGreaterThanOrEqual(97);
    expect(db.slowLarge.ms).toBe(900);
    expect(db.slowSmall).toBe(1);
    expect(db.top[0]).toEqual({ c: "products", n: 2, ms: 905 });
  });

  it("logs a very slow command with its size, and never what was asked", () => {
    const { run } = watched();
    run("find", { find: "users", filter: { phone: "9876543210" } }, 2600, { cursor: { firstBatch: [{ name: "y".repeat(40_000) }] }, ok: 1 });
    const [line] = named("db.slow");
    expect(line.details).toMatchObject({ command: "find", collection: "users", ms: 2600 });
    expect(line.details.bytes).toBeGreaterThan(40_000);
    expect(out.join("")).not.toContain("9876543210");
  });

  it("counts a timeout, a network failure and a server error apart, and only counts the code's own duplicate-key guard", () => {
    const { fail } = watched();
    fail("find", { find: "orders" }, 15_004, named_("MongoNetworkTimeoutError"));
    fail("find", { find: "orders" }, 30, named_("MongoNetworkError"));
    fail("update", { update: "orders" }, 12, named_("MongoServerError", { code: 13 }));
    fail("insert", { insert: "orders" }, 4, named_("MongoServerError", { code: 11000 }));
    const { db } = perf.snapshot();
    expect(db.failed).toEqual({ timeout: 1, network: 1, server: 1, other: 0 });
    expect(db.expected).toBe(1);
    const lines = named("db.failed");
    expect(lines.map((line) => line.details.reason)).toEqual(["MongoNetworkTimeoutError", "MongoNetworkError", "MongoServerError"]);
    expect(lines[2].details.errno).toBe(13);
  });

  it("shows how long connections took to open, why they closed and when the pool was cleared", () => {
    const { client } = watched();
    client.emit("connectionReady", { durationMS: 12 });
    client.emit("connectionReady", { durationMS: 4200 });
    for (const reason of ["idle", "idle", "error"]) client.emit("connectionClosed", { reason });
    client.emit("connectionPoolCleared", {});
    client.emit("connectionCheckedOut", { durationMS: 3 });
    client.emit("connectionCheckedOut", { durationMS: 2500 });
    client.emit("connectionCheckedIn", {});
    client.emit("connectionCheckedIn", {});
    client.emit("connectionCheckOutFailed", { durationMS: 10_000, reason: "timeout" });
    const { pool } = perf.snapshot();
    expect(pool).toMatchObject({ created: 2, readyMaxMs: 4200, closed: { idle: 2, error: 1 }, cleared: 1, peakInUse: 2, maxWaitMs: 2500, noConn: 1 });
    expect(named("db.slow-connect")).toHaveLength(1);
    expect(named("db.pool-cleared")).toHaveLength(1);
    expect(named("db.slow-connection")).toHaveLength(1);
    expect(named("db.no-connection")).toHaveLength(1);
  });

  it("shows the server monitor's round trips, a failed heartbeat and a server that stopped answering", () => {
    const { client } = watched();
    client.emit("serverHeartbeatSucceeded", { duration: 20 });
    client.emit("serverHeartbeatSucceeded", { duration: 40 });
    client.emit("serverHeartbeatFailed", { duration: 10_000, failure: named_("MongoNetworkTimeoutError") });
    client.emit("serverDescriptionChanged", { previousDescription: { type: "RSPrimary" }, newDescription: { type: "Unknown" } });
    client.emit("serverDescriptionChanged", { previousDescription: { type: "Unknown" }, newDescription: { type: "Unknown" } });
    const { sdam } = perf.snapshot();
    expect(sdam).toEqual({ hb: 2, hbAvgMs: 30, hbMaxMs: 40, hbFailed: 1, unknown: 1, waiting: 0 });
    expect(named("db.heartbeat-failed")[0].details).toEqual({ ms: 10_000, reason: "MongoNetworkTimeoutError" });
    expect(named("db.server-unknown")).toHaveLength(1);
  });

  it("leaves out the wait every first connection has, which db.connected already times", () => {
    serverSelectionLog.write({ operation: "handshake", message: WAITING });
    expect(perf.snapshot().sdam.waiting).toBe(0);
    expect(named("db.waiting-server")).toHaveLength(0);
  });

  it("notes when the driver is waiting for a server to choose, without writing its selector", () => {
    serverSelectionLog.write({ operation: "find", message: WAITING, selector: "{ \"secret\": \"9876543210\" }" });
    // the driver's other notices (if its own logging were switched on) are not counted
    serverSelectionLog.write({ operation: "find", message: "Server selection succeeded" });
    expect(perf.snapshot().sdam.waiting).toBe(1);
    expect(named("db.waiting-server")[0].details).toEqual({ operation: "find" });
    expect(out.join("")).not.toContain("9876543210");
  });

  it("splits a slow page into the time a command was in flight and the rest", () => {
    const { client, run } = watched();
    const now = vi.spyOn(performance, "now");
    // page starts 1000; a command runs 1100 -> 2600; the response ends 4200
    now.mockReturnValueOnce(1000).mockReturnValueOnce(1100).mockReturnValueOnce(2600).mockReturnValueOnce(4200);
    const done = perf.page();
    expect(done).toBeTypeOf("function");
    client.emit("commandStarted", { requestId: 99, commandName: "find", command: { find: "products" } });
    client.emit("commandSucceeded", { requestId: 99, commandName: "find", duration: 1500, reply: { ok: 1 } });
    done!();
    now.mockRestore();
    void run;
    const [line] = named("perf.slow-page");
    expect(line.details).toMatchObject({ ms: 3200, dbMs: 1500, appMs: 1700, cmds: 1, cold: expect.any(Boolean) });
    expect(perf.snapshot().pages).toMatchObject({ n: 1, over3000: 1, avgMs: 3200, avgDbMs: 1500 });
  });
});

describe("keeping it light and private", () => {
  it("writes the summary only when something happens after the minute, never from a timer", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { run } = watched();
    run("find", { find: "products" }, 10);
    run("find", { find: "products" }, 30);
    vi.setSystemTime(Date.now() + 61_000);
    // a minute passes with nothing happening: nothing is written
    expect(out).toEqual([]);
    run("find", { find: "users" }, 5);
    const [line] = named("perf.minute");
    expect(line.details).toMatchObject({ db: { cmds: 2 }, windowS: expect.any(Number) });
    // the new command belongs to the next minute
    expect(perf.snapshot().db.cmds).toBe(1);
  });

  it("writes no summary for a minute in which nothing happened", () => {
    perf.flush();
    expect(named("perf.minute")).toHaveLength(0);
  });

  it("caps the lines of its own at 20 a minute and counts the rest", () => {
    const { client } = watched();
    for (let i = 0; i < 30; i++) client.emit("connectionPoolCleared", {});
    expect(named("db.pool-cleared")).toHaveLength(20);
    expect(perf.snapshot().suppressed).toBe(10);
  });

  it("counts the shop cache by key prefix, so a person's id is never in it, and measures what each read returned", async () => {
    await shared("header:user-abc-123:offer", async () => [{ n: 1 }], 30);
    await shared("header:user-abc-123:offer", async () => [{ n: 1 }], 30);
    const { cache } = perf.snapshot();
    // SHOP_CACHE_SECONDS=0 in the tests: every call is a read
    expect(cache.header).toMatchObject({ miss: 2, read: 2 });
    expect(JSON.stringify(perf.snapshot())).not.toContain("user-abc-123");
  });
});
