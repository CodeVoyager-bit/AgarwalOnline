import { EventEmitter } from "node:events";
import { afterAll, describe, expect, it, vi } from "vitest";

// the connection's Vercel settings are read when the file loads, as on a real server start
process.env.VERCEL_DEPLOYMENT_ID = "dpl_test";
const { mongoClient, watchSlowQueries } = await import("../src/lib/db/connect");
afterAll(() => {
  delete process.env.VERCEL_DEPLOYMENT_ID;
});

describe("the database connection on Vercel", () => {
  it("compresses, holds no idle connection over a sleep, and Vercel's pool helper accepts it", () => {
    // building the client opens nothing; attachDatabasePool throws on a pool it doesn't know
    const client = mongoClient("mongodb://127.0.0.1:1/never-opened");
    expect(client.options.compressors).toContain("zlib");
    expect(client.options.minPoolSize).toBe(0);
    expect(client.options.maxIdleTimeMS).toBe(5000);
    expect(client.listenerCount("connectionCheckedOut")).toBe(2);
  });

  it("logs slow and failed commands by name and collection, never the query", () => {
    const client = new EventEmitter();
    watchSlowQueries(client as never);
    const written = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const run = (requestId: number, commandName: string, command: object, end: string, extra: object) => {
      client.emit("commandStarted", { requestId, commandName, command });
      client.emit(end, { requestId, commandName, ...extra });
    };
    run(1, "find", { find: "products", filter: {} }, "commandSucceeded", { duration: 120 });
    run(2, "find", { find: "users", filter: { phone: "9876543210" } }, "commandSucceeded", { duration: 2600 });
    run(3, "getMore", { getMore: 7, collection: "inventoryitems" }, "commandFailed", { duration: 15004, failure: new TypeError("socket") });
    client.emit("connectionCheckedOut", { durationMS: 12 });
    client.emit("connectionCheckedOut", { durationMS: 4000 });
    const lines = written.mock.calls.map(([line]) => JSON.parse(String(line)));
    written.mockRestore();
    expect(lines.map((line) => [line.event, line.details])).toEqual([
      ["db.slow", { command: "find", collection: "users", ms: 2600 }],
      ["db.failed", { command: "getMore", collection: "inventoryitems", ms: 15004, reason: "TypeError" }],
      ["db.slow-connection", { ms: 4000 }],
    ]);
    expect(JSON.stringify(lines)).not.toContain("9876543210");
  });
});
