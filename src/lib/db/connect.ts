import { attachDatabasePool } from "@vercel/functions/db-connections";
import mongoose from "mongoose";
import { getEnv } from "../env";
import { log } from "../logger";
import { onCloudflare, requestScope } from "./request-scope";
type MongoClient = InstanceType<typeof mongoose.mongo.MongoClient>;
const globalDB = globalThis as typeof globalThis & {
  mongoPromise?: Promise<typeof mongoose>;
  mongoClients?: Map<string, MongoClient>;
  cloudflareClient?: MongoClient;
  /** On Cloudflare: the deployment whose indexes this copy has checked. */
  indexesFor?: string;
};

/**
 * On Vercel a copy of the app that wakes from sleep is a new server start, and Mongoose re-creates
 * every collection and index at each start: about 160 commands for 52 models, beside the first
 * visitor's page, on a cluster allowed 100 commands a second. There they are built once per
 * deployment instead (`indexesOncePerDeploy`). `npm run dev`, the tests and the scripts have no
 * deployment id and keep Mongoose's way.
 */
const DEPLOY = process.env.VERCEL_DEPLOYMENT_ID;
if (DEPLOY || onCloudflare) {
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
}

/**
 * Logs what keeps pages waiting: a command, or a wait for a connection, that took `ms` or more, and
 * every command that failed (a timeout on a dead connection among them). Only the command's name and
 * collection: the queries themselves hold customers' details.
 */
export function watchSlowQueries(client: Pick<MongoClient, "on">, ms = 2000) {
  // which collection each command in flight is on: the events that end one don't say
  const inFlight = new Map<number, string>();
  const take = (requestId: number) => {
    const collection = inFlight.get(requestId);
    inFlight.delete(requestId);
    return collection;
  };
  client.on("commandStarted", ({ requestId, commandName, command }) => {
    const target = command.collection ?? command[commandName];
    if (typeof target === "string") inFlight.set(requestId, target);
  });
  client.on("commandSucceeded", ({ requestId, commandName, duration }) => {
    const collection = take(requestId);
    if (duration >= ms) log("warn", "db.slow", { command: commandName, collection, ms: Math.round(duration) });
  });
  client.on("commandFailed", ({ requestId, commandName, duration, failure }) => {
    log("warn", "db.failed", { command: commandName, collection: take(requestId), ms: Math.round(duration), reason: failure.name });
  });
  client.on("connectionCheckedOut", ({ durationMS }) => {
    if (durationMS >= ms) log("warn", "db.slow-connection", { ms: Math.round(durationMS) });
  });
  client.on("connectionCheckOutFailed", ({ durationMS, reason }) => {
    log("warn", "db.no-connection", { ms: Math.round(durationMS), reason });
  });
}

/**
 * The one MongoClient per server process and database address. Mongoose and better-auth share
 * it, so each copy of the app holds one pool to Atlas instead of two (the free cluster allows 500
 * connections in all, and every Vercel instance is a copy). It lives on globalThis so a dev
 * hot reload reuses it instead of leaking a new one.
 */
export function mongoClient(uri?: string): MongoClient {
  if (onCloudflare) return cloudflareClient();
  uri ??= getEnv().MONGODB_URI;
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
      maxPoolSize: 5,
      maxConnecting: 4,
      // On Vercel a copy sleeps between visits, and a connection held open over the sleep could be dead
      // on waking: the next query then waited out the 15 s above (live site, 2026-12-01). So there none is
      // held: idle ones close after 5 s, and attachDatabasePool keeps the copy awake that long to do it.
      // Elsewhere one stays warm (src/instrumentation.ts opens it at start), the rest close after a minute.
      minPoolSize: DEPLOY ? 0 : 1,
      maxIdleTimeMS: DEPLOY ? 5_000 : 60_000,
      // The free cluster slows down past 10 GB out in a week, counted as the bytes travel; the shelf alone
      // is megabytes, several times smaller compressed. zlib is built into Node.
      compressors: ["zlib"],
      // for watchSlowQueries
      monitorCommands: true,
    });
    if (DEPLOY) attachDatabasePool(client);
    watchSlowQueries(client);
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
  ]);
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

/*
 * Cloudflare Workers can't use a connection opened for one request in another, so a pool shared by
 * every page (as above) can't work there. Each request gets a client of its own instead, opened by
 * its first query and closed by worker.ts once the page has been sent and its queries have finished;
 * a page that needs nothing from the database (most guest pages, from the shop cache) opens none.
 * That costs a new connection (a TLS handshake and sign-in, roughly 0.3 s) per page that queries.
 *
 * Mongoose and better-auth hold on to one client, database and collection object each, so on
 * Cloudflare they get stand-ins, made once, that pass every call on to the current request's own.
 */

/** The current request's own client, made by its first query. */
function requestClient(): MongoClient {
  const scope = requestScope();
  if (!scope) throw new Error("The database was used outside a request");
  if (scope.client) return scope.client as MongoClient;
  if (scope.closed) throw new Error("The database was used after its request had finished");
  const client = new mongoose.mongo.MongoClient(getEnv().MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10_000,
    socketTimeoutMS: 15_000,
    waitQueueTimeoutMS: 10_000,
    // each connection is a new handshake and a page's queries are short: two at a time
    maxPoolSize: 2,
    minPoolSize: 0,
    // checks the servers by asking now and then, without keeping a second connection to each open
    serverMonitoringMode: "poll",
    compressors: ["zlib"],
    monitorCommands: true,
  });
  watchSlowQueries(client);
  let running = 0;
  client.on("commandStarted", () => running++);
  client.on("commandSucceeded", () => running--);
  client.on("commandFailed", () => running--);
  scope.client = client;
  scope.closers.push(async () => {
    // what is still going (an after() task, a shelf read another page is waiting for) finishes first
    const giveUp = Date.now() + 20_000;
    await Promise.race([Promise.allSettled(scope.pending), new Promise((resolve) => setTimeout(resolve, 20_000))]);
    while (running > 0 && Date.now() < giveUp) await new Promise((resolve) => setTimeout(resolve, 100));
    await client.close();
  });
  return client;
}

/** An object shaped like `template` that reads everything from `current()` (the template outside a request). */
function forward<T extends object>(template: T, current: () => T, own: Record<string, unknown> = {}): T {
  return new Proxy(template, {
    get(target, key) {
      if (typeof key === "string" && Object.hasOwn(own, key)) return own[key];
      const real = requestScope() ? current() : target;
      const value = Reflect.get(real, key, real);
      return typeof value === "function" ? value.bind(real) : value;
    },
  });
}

/** The stand-in client: made once, never connected itself (its address is a placeholder). */
function cloudflareClient(): MongoClient {
  if (globalDB.cloudflareClient) return globalDB.cloudflareClient;
  const template = new mongoose.mongo.MongoClient("mongodb://cloudflare.invalid");
  const db = (name?: string) =>
    forward(template.db(name), () => requestClient().db(name), {
      collection: (collection: string, options?: object) =>
        forward(template.db(name).collection(collection), () =>
          requestClient().db(name).collection(collection, options),
        ),
    });
  return (globalDB.cloudflareClient = forward(template, requestClient, { db }));
}

if (onCloudflare) {
  // Mongoose treats the stand-ins as an open connection: it never waits for one, nor makes one
  mongoose.set("bufferCommands", false);
  const client = cloudflareClient();
  const connection = mongoose.connection as unknown as {
    client: MongoClient;
    db: unknown;
    _readyState: number;
    _hasOpened: boolean;
  };
  connection.client = client;
  connection.db = client.db();
  connection._readyState = mongoose.ConnectionStates.connected;
  connection._hasOpened = true;
}

export async function connectDB() {
  if (onCloudflare) {
    // the first request a copy of the app answers checks the indexes for this deployment, as on Vercel
    const scope = requestScope();
    if (scope?.deploy && globalDB.indexesFor !== scope.deploy) {
      globalDB.indexesFor = scope.deploy;
      scope.pending.push(
        indexesOncePerDeploy(cloudflareClient().db(), scope.deploy).catch((error) => {
          globalDB.indexesFor = undefined;
          log("warn", "db.indexes-failed", { error });
        }),
      );
    }
    return mongoose;
  }
  if (!globalDB.mongoPromise)
    globalDB.mongoPromise = (async () => {
      // a test or script that connected Mongoose its own way keeps that connection
      if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) return mongoose;
      const client = mongoClient();
      await client.connect();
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
