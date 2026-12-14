import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error -- plain JavaScript, run by node inside the staging container
import { refuseUnlessStaging, scrub } from "../scripts/scrub-staging.mjs";

const uri = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27028/ags_test_scrub?replicaSet=ags-local";

describe("scrubbing the staging copy", () => {
  let db: mongoose.mongo.Db;
  const owner = new mongoose.Types.ObjectId();
  const shopper = new mongoose.Types.ObjectId();
  beforeAll(async () => {
    await mongoose.connect(uri.replace(/\/[^/?]+(\?|$)/, "/ags_test_scrub$1"));
    db = mongoose.connection.db!;
    await db.dropDatabase();
    await db.collection("users").insertMany([
      { _id: owner, name: "Owner", email: "owner@shop.test", phone: "9876500001", roles: ["customer", "super-admin"] },
      { _id: shopper, name: "Asha Patil", email: "asha@gmail.test", phone: "9876500002", image: "https://x/a.jpg", roles: ["customer"] },
    ]);
    await db.collection("authAccounts").insertMany([
      { userId: owner, providerId: "credential", password: "hash" },
      { userId: shopper, providerId: "google", accessToken: "t", refreshToken: "r" },
    ]);
    await db.collection("authSessions").insertOne({ userId: shopper, token: "s" });
    await db.collection("pushdevices").insertOne({ userId: shopper, endpoint: "https://push.example/1" });
    await db.collection("orders").insertOne({
      number: "A-1",
      customerId: shopper,
      totalPaise: 12000,
      address: { name: "Asha Patil", phone: "9876500002", line: "12 Real Street", instructions: "ring twice" },
      bill: { name: "Patil Traders", gstin: "27ABCDE1234F1Z5", revision: 0 },
    });
    await db.collection("families").insertOne({ name: "Patils", children: [{ name: "Riya", className: "5" }] });
    await db.collection("chatmessages").insertOne({ body: "my number is 9876500002" });
    await db.collection("products").insertOne({ name: { en: "Blue pen" }, pricePaise: 1000 });
  });
  afterAll(async () => {
    await db.dropDatabase();
    await mongoose.disconnect();
  });

  it("runs only on staging, never against Atlas", () => {
    const local = "mongodb://root:x@mongodb-abc:27017/agarwal?replicaSet=rs0";
    expect(() => refuseUnlessStaging({ APP_ORIGIN: "https://agarwalonline.in", MONGODB_URI: local })).toThrow("only runs on staging");
    expect(() => refuseUnlessStaging({ MONGODB_URI: local })).toThrow("only runs on staging");
    expect(() =>
      refuseUnlessStaging({ APP_ORIGIN: "https://staging.agarwalonline.in", MONGODB_URI: "mongodb+srv://u:p@cluster0.ab1cd.mongodb.net/agarwal" }),
    ).toThrow("Atlas");
    expect(() => refuseUnlessStaging({ APP_ORIGIN: "https://staging.agarwalonline.in", MONGODB_URI: local })).not.toThrow();
  });

  it("only counts until told to apply", async () => {
    const rows = await scrub(db);
    expect(rows).toContainEqual(["users", "change", 1]);
    expect(rows).toContainEqual(["pushdevices", "delete", 1]);
    expect((await db.collection("users").findOne({ _id: shopper }))!.name).toBe("Asha Patil");
  });

  it("takes out customers' details and sign-ins, and keeps staff, products and money", async () => {
    await scrub(db, { apply: true });
    const asha = (await db.collection("users").findOne({ _id: shopper }))!;
    expect(asha.name).toMatch(/^Shopper [0-9a-f]{6}$/);
    expect(asha.email).toBe(`shopper-${shopper}@example.invalid`);
    expect(asha.phone).toBeUndefined();
    expect(asha.image).toBeUndefined();
    expect(await db.collection("users").findOne({ _id: owner })).toMatchObject({ name: "Owner", email: "owner@shop.test", phone: "9876500001" });
    expect(await db.collection("authAccounts").find().toArray()).toEqual([expect.objectContaining({ userId: owner, password: "hash" })]);
    expect(await db.collection("authSessions").countDocuments()).toBe(0);
    expect(await db.collection("pushdevices").countDocuments()).toBe(0);

    const order = (await db.collection("orders").findOne({ number: "A-1" }))!;
    expect(order.address).toEqual({ name: "Test shopper", phone: "9999999999", line: "Test address, Staging Road" });
    expect(order.bill).toEqual({ revision: 0 });
    expect(order.totalPaise).toBe(12000);
    expect((await db.collection("families").findOne())!).toMatchObject({ name: "Test family", children: [{ name: "Child", className: "5" }] });
    expect((await db.collection("chatmessages").findOne())!.body).toBe("(removed on staging)");
    expect((await db.collection("products").findOne())!).toMatchObject({ name: { en: "Blue pen" }, pricePaise: 1000 });
  });
});
