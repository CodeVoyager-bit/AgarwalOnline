// Moves every photo off Cloudinary onto the shop's own server, once, after the move to Hostinger
// (docs/hosting/HOSTINGER_RUNBOOK.md). Runs inside the app's container (Coolify → the app → Terminal),
// where MONGODB_URI is set and .local/uploads is the photos volume:
//   node scripts/migrate-photos-to-disk.mjs           only looks: what it would move and rewrite
//   node scripts/migrate-photos-to-disk.mjs --apply   downloads, resizes and rewrites the addresses
// Every Cloudinary address in every collection is found (products, orders' lines, settings…). A public
// photo gets the four widths /media serves (as src/lib/evidence/disk.ts makes them); a private one
// (complaint, packing, delivery) keeps only its original, behind /api/evidence/<id> and its sign-in check.
// Safe to run again: photos already moved are listed in .local/uploads/cloudinary-map.json.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MongoClient } from "mongodb";
import sharp from "sharp";

const APPLY = process.argv.includes("--apply");
const UPLOADS = path.join(process.cwd(), ".local", "uploads");
const MAP_FILE = path.join(UPLOADS, "cloudinary-map.json");
const WIDTHS = [320, 640, 1280, 1600]; // as src/lib/evidence/disk.ts
const PUBLIC = new Set(["product", "product-draft", "team"]);
const TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
const isCloudinary = (value) => typeof value === "string" && value.startsWith("https://res.cloudinary.com/");

/** [path, address] for every Cloudinary address in a document, at any depth. */
function* addresses(value, at = "") {
  if (isCloudinary(value)) yield [at, value];
  else if (Array.isArray(value)) for (const [i, item] of value.entries()) yield* addresses(item, at ? `${at}.${i}` : `${i}`);
  else if (value && Object.getPrototypeOf(value) === Object.prototype)
    for (const [key, item] of Object.entries(value)) yield* addresses(item, at ? `${at}.${key}` : key);
}

if (!process.env.MONGODB_URI) throw Error("MONGODB_URI is not set");
// /media exists only on the shop's own server: run against Atlas, this breaks every photo of the live shop
// on Vercel (it did once, 14 Dec 2026, when staging's MONGODB_URI was Vercel's by mistake)
if (/\.mongodb\.net$/i.test(new URL(process.env.MONGODB_URI).hostname))
  throw Error("MONGODB_URI is MongoDB Atlas: the photo move only runs on the server's own database. Nothing changed.");
const client = await new MongoClient(process.env.MONGODB_URI).connect();
const db = client.db();
const moved = JSON.parse(await readFile(MAP_FILE, "utf8").catch(() => "{}"));

// private photos are known by their upload record; each keeps its /api/evidence address
const evidence = db.collection("uploadedevidences");
const privateIds = new Map();
for await (const doc of evidence.find({ provider: "cloudinary" }, { projection: { url: 1, purpose: 1 } }))
  if (!PUBLIC.has(doc.purpose)) privateIds.set(doc.url, String(doc._id));

// 1. find every address
const found = []; // { collection, _id, at, url }
const textOnly = []; // documents that mention Cloudinary but not as a whole address: for a person to look at
for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
  if (name.startsWith("system.")) continue;
  for await (const doc of db.collection(name).find()) {
    const here = [...addresses(doc)];
    for (const [at, url] of here) found.push({ collection: name, _id: doc._id, at, url });
    if (JSON.stringify(doc).split("res.cloudinary.com").length - 1 > here.length) textOnly.push(`${name} ${doc._id}`);
  }
}
const urls = [...new Set(found.map((f) => f.url))];
const perCollection = {};
for (const f of found) perCollection[f.collection] = (perCollection[f.collection] ?? 0) + 1;
console.log(`Cloudinary addresses: ${found.length} in`, perCollection);
console.log(`Photos: ${urls.length} (${urls.filter((u) => privateIds.has(u)).length} private), already moved: ${urls.filter((u) => moved[u]).length}`);
if (textOnly.length) console.log("Mentioned in text only (not changed, look at these):", textOnly);
if (!APPLY) {
  console.log("Nothing changed. Run again with --apply to move them.");
  await client.close();
  process.exit(0);
}

// 2. download and store each photo not moved yet
await mkdir(UPLOADS, { recursive: true });
const failed = [];
for (const url of urls) {
  if (moved[url]) continue;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const extension = TYPES[(response.headers.get("content-type") ?? "").split(";")[0]] ?? "jpg";
    const base = `${Date.now()}-${randomUUID()}`;
    const evidenceId = privateIds.get(url);
    if (!evidenceId)
      for (const width of WIDTHS)
        await sharp(bytes, { failOn: "error" })
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(path.join(UPLOADS, `${base}-${width}.webp`));
    await writeFile(path.join(UPLOADS, `${base}.${extension}`), bytes, { flag: "wx" });
    moved[url] = { key: `${base}.${extension}`, url: evidenceId ? `/api/evidence/${evidenceId}` : `/media/${base}` };
    await writeFile(MAP_FILE, JSON.stringify(moved, null, 1));
  } catch (error) {
    failed.push(`${url}: ${error.message}`);
  }
}

// 3. the upload records first (they also say where the file now is), then every address everywhere
let records = 0;
for (const [url, to] of Object.entries(moved))
  records += (
    await evidence.updateMany({ provider: "cloudinary", url }, { $set: { provider: "local", storageKey: to.key, url: to.url } })
  ).modifiedCount;
let rewritten = 0;
for (const f of found) {
  if (!moved[f.url]) continue;
  rewritten += (
    await db.collection(f.collection).updateOne({ _id: f._id, [f.at]: f.url }, { $set: { [f.at]: moved[f.url].url } })
  ).modifiedCount;
}
console.log(`Moved photos: ${Object.keys(moved).length}, upload records updated: ${records}, addresses rewritten: ${rewritten}`);
if (failed.length) console.log(`Failed (left on Cloudinary; run again to retry):\n  ${failed.join("\n  ")}`);
await client.close();
process.exit(failed.length ? 1 : 0);
