// Takes real customers' details out of the staging copy of the shop (docs/hosting/HOSTINGER_RUNBOOK.md,
// section 7). Staging is filled from a copy of the live data to rehearse the move, and then holds real
// names, phones, addresses and push subscriptions: one wrong cron run or test email reaches real people.
// Runs inside the STAGING app's container (Coolify → the staging app → Terminal):
//   node scripts/scrub-staging.mjs           only counts what it would change
//   node scripts/scrub-staging.mjs --apply   changes it
// It refuses unless APP_ORIGIN is a staging.… address and MONGODB_URI is not MongoDB Atlas. Staff keep
// their names and sign-ins; customers become "Shopper 1a2b3c" at shopper-<id>@example.invalid, with no
// phone and no way to sign in; every session, sign-in code, push subscription and notification is deleted.
// Products, stock, prices and orders' lines and totals are left as they are.
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";

const STAFF = ["delivery", "admin", "super-admin", "tech"]; // src/lib/auth/permissions.ts
const CUSTOMER = { roles: { $nin: STAFF } };
const GONE = "(removed on staging)";
const ADDRESS = { name: "Test shopper", phone: "9999999999", line: "Test address, Staging Road" };

export function refuseUnlessStaging(env) {
  const origin = URL.canParse(env.APP_ORIGIN ?? "") ? new URL(env.APP_ORIGIN).hostname : "";
  if (!origin.startsWith("staging."))
    throw Error(`APP_ORIGIN is "${origin}", not a staging.… address: the scrub only runs on staging. Nothing changed.`);
  if (!URL.canParse(env.MONGODB_URI ?? "")) throw Error("MONGODB_URI is not set or not one address. Nothing changed.");
  if (/\.mongodb\.net$/i.test(new URL(env.MONGODB_URI).hostname))
    throw Error("MONGODB_URI is MongoDB Atlas, where the live shop's data is. Nothing changed.");
}

/** [collection, filter, update or "delete"], in order: customers are found before their sign-ins go. */
async function steps(db) {
  const customers = await db.collection("users").distinct("_id", CUSTOMER);
  const theirs = { userId: { $in: [...customers, ...customers.map(String)] } };
  return [
    [
      "users",
      CUSTOMER,
      [
        {
          $set: {
            name: { $concat: ["Shopper ", { $substrCP: [{ $toString: "$_id" }, 18, 6] }] },
            email: { $concat: ["shopper-", { $toString: "$_id" }, "@example.invalid"] },
            emailVerified: false,
            phoneVerified: false,
          },
        },
        { $unset: ["phone", "image"] },
      ],
    ],
    ["authAccounts", theirs, "delete"],
    // staff keep their passwords; nobody's Google tokens stay
    ["authAccounts", {}, { $unset: { accessToken: "", refreshToken: "", idToken: "" } }],
    ["authSessions", {}, "delete"],
    ["authVerifications", {}, "delete"],
    ["otpchallenges", {}, "delete"],
    ["pushdevices", {}, "delete"],
    ["notifications", {}, "delete"],
    ["addresses", {}, { $set: ADDRESS, $unset: { landmark: "", instructions: "" } }],
    [
      "orders",
      {},
      {
        $set: Object.fromEntries(Object.entries(ADDRESS).map(([k, v]) => [`address.${k}`, v])),
        $unset: { "address.instructions": "", "bill.name": "", "bill.gstin": "" },
      },
    ],
    ["chatmessages", {}, { $set: { body: GONE } }],
    ["complaints", {}, { $set: { description: GONE } }],
    ["returnrequests", {}, { $unset: { notes: "" } }],
    ["orderfeedbacks", {}, { $unset: { comment: "", "reply.body": "" } }],
    [
      "families",
      {},
      [
        {
          $set: {
            name: "Test family",
            children: { $map: { input: { $ifNull: ["$children", []] }, in: { $mergeObjects: ["$$this", { name: "Child" }] } } },
          },
        },
      ],
    ],
    ["schools", {}, { $unset: { contactName: "", phone: "", email: "", notes: "" } }],
    ["schoolaccessrequests", {}, { $unset: { message: "", reason: "" } }],
    // who did what and when stays; what was typed or sent (phones, emails) goes
    ["auditlogs", {}, { $unset: { details: "" } }],
  ];
}

/** Counts (apply = false) or changes (apply = true) everything; returns [collection, what, count] rows. */
export async function scrub(db, { apply = false } = {}) {
  const rows = [];
  for (const [name, filter, update] of await steps(db)) {
    const collection = db.collection(name);
    const what = update === "delete" ? "delete" : "change";
    let count;
    if (!apply) count = await collection.countDocuments(filter);
    else if (update === "delete") count = (await collection.deleteMany(filter)).deletedCount;
    else count = (await collection.updateMany(filter, update)).matchedCount;
    rows.push([name, what, count]);
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const apply = process.argv.includes("--apply");
  refuseUnlessStaging(process.env);
  const client = await new MongoClient(process.env.MONGODB_URI).connect();
  const db = client.db();
  console.log(`database "${db.databaseName}" at ${new URL(process.env.MONGODB_URI).hostname}`);
  for (const [name, what, count] of await scrub(db, { apply })) console.log(`${name.padEnd(22)} ${what} ${count}`);
  console.log(apply ? "Done." : "Nothing changed. Run again with --apply to scrub.");
  await client.close();
}
