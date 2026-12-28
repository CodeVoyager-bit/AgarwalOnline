import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, User } from "../src/lib/db/models";
import { Address, CartLine, Order } from "../src/lib/commerce/models";
import { Notification, WishlistItem } from "../src/lib/engagement/models";
import { Family } from "../src/lib/family/models";
import { getAuth } from "../src/lib/auth/better-auth";
import { deleteAccount, deleteBlocker, DeleteBlocked } from "../src/lib/profile/delete-account";

const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)("Deleting your own account", () => {
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    // what the login library left in the live database: connecting takes it away
    const direct = await mongoose.createConnection(uri).asPromise();
    await direct.collection("users").createIndex({ email: 1 }, { name: "users_email_uidx", unique: true });
    await direct.close();
    await connectDB();
    await vi.waitFor(
      async () =>
        expect((await mongoose.connection.collection("users").indexes()).find((index) => index.name === "users_email_uidx" && !index.partialFilterExpression)).toBeUndefined(),
      { timeout: 9000 },
    );
  });
  beforeEach(async () => {
    for (const m of Object.values(mongoose.models)) await m.deleteMany({});
    for (const name of ["authSessions", "authAccounts"]) await mongoose.connection.collection(name).deleteMany({});
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const customer = (extra = {}) =>
    User.create({ name: "Priya Sharma", phone: "9000000071", email: "priya@example.com", roles: ["customer"], ...extra });
  const order = (customerId: unknown, extra = {}) =>
    Order.create({
      customerId,
      number: `AO-${Math.random().toString(36).slice(2, 8)}`,
      idempotencyKey: Math.random().toString(36),
      items: [],
      address: { name: "Priya Sharma", phone: "9000000071", line: "1 Station Road", pin: "410208" },
      paymentMethod: "cod",
      orderStatus: "completed",
      deliveryStatus: "delivered",
      ...extra,
    });

  it("works for the second person too: accounts without an email don't clash", async () => {
    // the login library makes its own indexes when it starts, the phone's right after the email's
    getAuth();
    await vi.waitFor(
      async () => expect((await mongoose.connection.collection("users").indexes()).map((index) => index.name)).toContain("users_phone_uidx"),
      { timeout: 10000 },
    );
    await new Promise((done) => setTimeout(done, 500));

    const [one, two] = [await customer(), await customer({ phone: "9000000072", email: "second@example.com" })];
    await deleteAccount(String(one._id));
    await deleteAccount(String(two._id));
    expect(await User.countDocuments({ active: false, email: { $exists: false } })).toBe(2);
    // two accounts still can't have the same email
    await customer();
    await expect(customer({ phone: "9000000073" })).rejects.toThrow(/duplicate key/);
  });

  it("removes what is theirs, keeps the bills, and leaves no name, number or email", async () => {
    const user = await customer();
    const id = user._id;
    await Address.create({ customerId: id, areaId: new mongoose.Types.ObjectId(), name: "Priya", phone: "9000000071", line: "1 Station Road", pin: "410208" });
    await Notification.create({ userId: id, type: "order", title: "Hello", body: "Hello" });
    await WishlistItem.create({ customerId: id, productId: new mongoose.Types.ObjectId() });
    await CartLine.create({ customerId: id, variantId: new mongoose.Types.ObjectId(), quantity: 1 });
    await mongoose.connection.collection("authSessions").insertOne({ userId: id, token: "t" });
    const past = await order(id);

    await deleteAccount(String(id));

    expect(await Address.countDocuments({ customerId: id })).toBe(0);
    expect(await Notification.countDocuments({ userId: id })).toBe(0);
    expect(await WishlistItem.countDocuments({ customerId: id })).toBe(0);
    expect(await CartLine.countDocuments({ customerId: id })).toBe(0);
    expect(await mongoose.connection.collection("authSessions").countDocuments({ userId: id })).toBe(0);
    expect(await Order.exists({ _id: past._id })).toBeTruthy();
    const left = await User.findById(id).lean<Record<string, unknown>>();
    expect(left).toMatchObject({ name: "Deleted customer", active: false });
    expect(left).not.toHaveProperty("phone");
    expect(left).not.toHaveProperty("email");
    expect(await AuditLog.countDocuments({ action: "profile.delete", target: String(id) })).toBe(1);
    // the number and email are free again
    await expect(customer()).resolves.toBeTruthy();
  });

  it("waits for an order that hasn't arrived, and won't touch staff", async () => {
    const shopper = await customer();
    await order(shopper._id, { orderStatus: "placed", deliveryStatus: "out-for-delivery" });
    await expect(deleteAccount(String(shopper._id))).rejects.toBeInstanceOf(DeleteBlocked);
    expect(await deleteBlocker(String(shopper._id))).toMatch(/hasn’t been delivered/);
    expect((await User.findById(shopper._id))?.name).toBe("Priya Sharma");

    const staff = await customer({ phone: "9000000072", email: "staff@example.com", roles: ["customer", "admin"] });
    expect(await deleteBlocker(String(staff._id))).toMatch(/staff account/);
  });

  it("deletes a family of one, leaves a family of two, and won't strand the others", async () => {
    const solo = await customer();
    await Family.create({ name: "Sharmas", ownerId: solo._id, adults: [solo._id], inviteToken: "a" });
    await deleteAccount(String(solo._id));
    expect(await Family.countDocuments({})).toBe(0);

    const owner = await customer({ phone: "9000000073", email: "o@example.com" });
    const member = await customer({ phone: "9000000074", email: "m@example.com" });
    await Family.create({ name: "Guptas", ownerId: owner._id, adults: [owner._id, member._id], inviteToken: "b" });
    expect(await deleteBlocker(String(owner._id))).toMatch(/other adults/);
    await deleteAccount(String(member._id));
    expect((await Family.findOne({ ownerId: owner._id }))?.adults.map(String)).toEqual([String(owner._id)]);
  });
});
