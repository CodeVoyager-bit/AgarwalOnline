import { attachDatabasePool } from "@vercel/functions/db-connections";
import mongoose from "mongoose";
import { getEnv } from "../env";
import { log } from "../logger";
import { perf, serverSelectionLog, SLOW_MS } from "../perf";
type MongoClient = InstanceType<typeof mongoose.mongo.MongoClient>;
const globalDB = globalThis as typeof globalThis & {
  mongoPromise?: Promise<typeof mongoose>;
  mongoClients?: Map<string, MongoClient>;
};

/**
 * On Vercel a copy of the app that wakes from sleep is a new server start, and Mongoose re-creates
 * every collection and index at each start: about 160 commands for 52 models, beside the first
 * visitor's page, on a cluster allowed 100 commands a second. There they are built once per
 * deployment instead (`indexesOncePerDeploy`). The shop's own server (Dockerfile) does the same, with
 * the commit as the deployment id. `npm run dev`, the tests and the scripts have no deployment id and
 * keep Mongoose's way.
 */
const DEPLOY = process.env.VERCEL_DEPLOYMENT_ID || process.env.NEXT_DEPLOYMENT_ID || undefined;
/** Vercel's copies sleep between visits; the shop's own server is one process that never does. */
const ON_VERCEL = Boolean(process.env.VERCEL_DEPLOYMENT_ID);
if (DEPLOY) {
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
}

/**
 * Logs what keeps pages waiting: a command, or a wait for a connection, that took `ms` or more, and
 * every command that failed (a timeout on a dead connection among them), and feeds the counters
 * behind the `perf.minute` line (src/lib/perf.ts). Only the command's name and collection: the
 * queries themselves hold customers' details. A duplicate-key or write-conflict answer is the code's
 * own guard working, so it is counted but not logged.
 */
export function watchSlowQueries(client: Pick<MongoClient, "on">, ms = SLOW_MS) {
  // which collection each command in flight is on: the events that end one don't say
  const inFlight = new Map<number, string>();
  const take = (requestId: number) => {
    const collection = inFlight.get(requestId);
    inFlight.delete(requestId);
    return collection;
  };
  client.on("commandStarted", ({ requestId, commandName, command }) => {
    perf.commandStarted();
    const target = command.collection ?? command[commandName];
    if (typeof target === "string") inFlight.set(requestId, target);
  });
  client.on("commandSucceeded", ({ requestId, commandName, duration, reply }) => {
    perf.commandEnded();
    const collection = take(requestId);
    // how big the answer was, only for commands slow enough to ask whether the link or the cluster was slow
    const bytes = duration >= 200 ? replyBytes(reply) : undefined;
    perf.command(collection, duration, bytes);
    if (duration >= ms) log("warn", "db.slow", { command: commandName, collection, ms: Math.round(duration), bytes });
  });
  client.on("commandFailed", ({ requestId, commandName, duration, failure }) => {
    perf.commandEnded();
    const collection = take(requestId);
    const { expected } = perf.commandFailed(failure as { name?: string; code?: unknown }, duration);
    if (expected) return;
    const given = (failure as { code?: unknown }).code;
    const errno = typeof given === "number" ? given : undefined;
    log("warn", "db.failed", { command: commandName, collection, ms: Math.round(duration), reason: failure.name, errno });
  });
  client.on("connectionCheckedOut", ({ durationMS }) => {
    perf.checkedOut(durationMS);
    if (durationMS >= ms) log("warn", "db.slow-connection", { ms: Math.round(durationMS) });
  });
  client.on("connectionCheckOutFailed", ({ durationMS, reason }) => {
    perf.checkOutFailed();
    log("warn", "db.no-connection", { ms: Math.round(durationMS), reason });
  });
}

/** The BSON size of a command's reply, or undefined when it can't be worked out. */
function replyBytes(reply: unknown) {
  try {
    return reply && typeof reply === "object" ? mongoose.mongo.BSON.calculateObjectSize(reply as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The pool and the servers, for the `perf.minute` line: how long a new connection took to be ready
 * (DNS, secure handshake, login), why connections closed ("error" is a dead one), a pool cleared after
 * a network error, and the server monitor's heartbeats (a round trip to the cluster that asks for
 * nothing, so it shows the link without any query or payload in it). These events are rare or small;
 * only the ones that point at a stall get a line of their own.
 */
export function watchPool(client: Pick<MongoClient, "on">, ms = SLOW_MS) {
  client.on("connectionReady", ({ durationMS }) => {
    perf.connectionReady(durationMS);
    if (durationMS >= ms) log("warn", "db.slow-connect", { ms: Math.round(durationMS) });
  });
  client.on("connectionClosed", ({ reason }) => perf.connectionClosed(String(reason)));
  client.on("connectionCheckedIn", () => perf.checkedIn());
  client.on("connectionPoolCleared", () => perf.poolCleared());
  client.on("serverHeartbeatSucceeded", ({ duration }) => perf.heartbeat(duration, false));
  client.on("serverHeartbeatFailed", ({ duration, failure }) => {
    perf.heartbeat(duration, true);
    log("warn", "db.heartbeat-failed", { ms: Math.round(duration), reason: failure?.name });
  });
  client.on("serverDescriptionChanged", ({ previousDescription, newDescription }) => {
    if (newDescription.type === "Unknown" && previousDescription.type !== "Unknown") {
      perf.serverUnknown();
      log("warn", "db.server-unknown", { was: previousDescription.type });
    }
  });
}

/**
 * The one MongoClient per server process and database address. Mongoose and better-auth share
 * it, so each copy of the app holds one pool to Atlas instead of two (the free cluster allows 500
 * connections in all, and every Vercel instance is a copy). It lives on globalThis so a dev
 * hot reload reuses it instead of leaking a new one.
 */
export function mongoClient(uri = getEnv().MONGODB_URI): MongoClient {
  globalDB.mongoClients ??= new Map();
  let client = globalDB.mongoClients.get(uri);
  if (!client) {
    // Mongoose's own driver class: `setClient` only accepts that one
    client = new mongoose.mongo.MongoClient(uri, {
      serverSelectionTimeoutMS: 5000,
      // The driver's own default is to wait for ever: on Vercel a query sent down a connection that
      // died while the copy slept never came back, and the page stayed on its skeleton until a
      // refresh. There it now fails after 15 s (a read is then retried once on a fresh connection),
      // and a page waiting for a free connection gives up after 10 s and shows "Try again". Only a
      // query in flight is timed. Not elsewhere: a migration or an index build from a script may
      // rightly take minutes, and the test server shares a laptop database that other suites keep
      // dropping and rebuilding, which held its pages past 10 s (2026-11-17).
      ...(DEPLOY ? { connectTimeoutMS: 10_000, socketTimeoutMS: 15_000, waitQueueTimeoutMS: 10_000 } : {}),
      // 5, not 10: under a rush Vercel runs many copies, and at 10 each about 50 copies filled the free
      // cluster's 500 connections; then every page failed for ~5 minutes (load test 2026-10-24). A guest
      // page needs 0–3 queries and a signed-in one ~13 short ones, so 5 at a time is plenty per copy.
      // The shop's own server is a single copy serving every visitor, so it gets more.
      maxPoolSize: ON_VERCEL ? 5 : 20,
      maxConnecting: 4,
      // On Vercel a copy sleeps between visits, and a connection held open over the sleep could be dead
      // on waking: the next query then waited out the 15 s above (live site, 2026-12-01). So there none is
      // held: idle ones close after 5 s, and attachDatabasePool keeps the copy awake that long to do it.
      // Elsewhere one stays warm (src/instrumentation.ts opens it at start), the rest close after a minute.
      minPoolSize: ON_VERCEL ? 0 : 1,
      maxIdleTimeMS: ON_VERCEL ? 5_000 : 60_000,
      // The free cluster slows down past 10 GB out in a week, counted as the bytes travel; the shelf alone
      // is megabytes, several times smaller compressed. zlib is built into Node.
      compressors: ["zlib"],
      // for watchSlowQueries
      monitorCommands: true,
      // the driver's own notice that it is waiting for a server to choose (src/lib/perf.ts); nothing else is logged
      mongodbLogPath: serverSelectionLog,
      mongodbLogComponentSeverities: { serverSelection: "info" },
    });
    if (ON_VERCEL) attachDatabasePool(client);
    watchSlowQueries(client);
    watchPool(client);
    globalDB.mongoClients.set(uri, client);
  }
  return client;
}

/**
 * better-auth keeps its sessions, accounts, codes and rate limits in collections of its own, not
 * Mongoose models, so nothing built their indexes: every signed-in page scanned all sessions to
 * find its own. Built whenever Mongoose's are; an index that exists costs one short command.
 */
function authIndexes(db: ReturnType<MongoClient["db"]>) {
  return Promise.all([
    // unique, as better-auth builds it too: asking for a plain one under the same name fails
    db.collection("authSessions").createIndex({ token: 1 }, { unique: true }),
    db.collection("authSessions").createIndex({ userId: 1 }),
    db.collection("authAccounts").createIndex({ userId: 1 }),
    db.collection("authAccounts").createIndex({ providerId: 1, accountId: 1 }),
    db.collection("authVerifications").createIndex({ identifier: 1 }),
    db.collection("authRateLimits").createIndex({ key: 1 }),
    dropPlainEmailIndex(db),
  ]);
}

/**
 * Better Auth 1.7.30 (live since 15 December 2026) made a unique index on every account's email, counting "no
 * email" as an email, so the second person to delete their account was refused. It no longer makes that one
 * (auth/better-auth.ts); this takes away the one it left. Emails stay unique by the index in db/models.ts.
 */
async function dropPlainEmailIndex(db: ReturnType<MongoClient["db"]>) {
  const users = db.collection("users");
  const made = await users.indexes().catch(() => []);
  if (made.some((index) => index.name === "users_email_uidx" && !index.partialFilterExpression)) await users.dropIndex("users_email_uidx");
}

/**
 * The first server start of a deployment builds every index and leaves a note in the database;
 * every later start reads the note (one command) and builds nothing. A build that failed leaves no
 * note, so the next start tries again.
 */
async function indexesOncePerDeploy(db: ReturnType<MongoClient["db"]>, deploy: string) {
  const notes = db.collection<{ _id: string; deploy: string; at: Date }>("appNotes");
  if ((await notes.findOne({ _id: "indexes" }))?.deploy === deploy) return;
  const { buildIndexes } = await import("./indexes");
  const failed = await buildIndexes();
  await authIndexes(db);
  log(failed.length ? "warn" : "info", "db.indexes-built", { deploy, failed });
  if (!failed.length) await notes.updateOne({ _id: "indexes" }, { $set: { deploy, at: new Date() } }, { upsert: true });
}

export async function connectDB() {
  if (!globalDB.mongoPromise)
    globalDB.mongoPromise = (async () => {
      // a test or script that connected Mongoose its own way keeps that connection
      if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) return mongoose;
      const client = mongoClient();
      const started = performance.now();
      await client.connect();
      perf.connected(performance.now() - started);
      mongoose.connection.setClient(client);
      void (DEPLOY ? indexesOncePerDeploy(client.db(), DEPLOY) : authIndexes(client.db())).catch((error) =>
        log("warn", "db.indexes-failed", { error }),
      );
      return mongoose;
    })().catch((error) => {
      globalDB.mongoPromise = undefined;
      throw error;
    });
  return globalDB.mongoPromise;
}
