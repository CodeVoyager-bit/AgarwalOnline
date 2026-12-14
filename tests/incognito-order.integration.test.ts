import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// the catalogue code the basket helpers import is marked server-only; this test is the server
vi.mock("server-only", () => ({}));
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { Category, InventoryItem, Product, ProductVariant, ServiceArea, User } from "../src/lib/db/models";
import { Address, CartLine, Order } from "../src/lib/commerce/models";
import { cancelOrder, checkout, reorder } from "../src/lib/commerce/service";
import { PRIVATE_ORDER_HOURS, notPrivate, shopperSees } from "../src/lib/commerce/incognito";
import { buyAgain } from "../src/lib/catalog/buy-again";
import { buyAgainFor } from "../src/lib/commerce/basket-extras";
import { Family } from "../src/lib/family/models";
import { Notification } from "../src/lib/engagement/models";
import { notify } from "../src/lib/engagement/service";
import { pendingFeedbackOrder } from "../src/lib/feedback/service";
import { invoiceOrder } from "../src/lib/family/service";
import { POLICY_VERSION } from "../src/lib/legal/version";

const uri = process.env.TEST_MONGODB_URI;
const HOUR = 3_600_000;
describe.skipIf(!uri)("Incognito orders", () => {
  let customer: string, address: string, variant: string;
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4), MOCK_OTP: "true" });
    await connectDB();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    const user = await User.create({ name: "Test Customer", phone: "9000000291", roles: ["customer"] });
    customer = String(user._id);
    const category = await Category.create({ slug: "staples", name: { en: "Staples", mr: "धान्य" } });
    const product = await Product.create({
      slug: "rice", name: { en: "Rice", mr: "तांदूळ" }, description: { en: "Rice", mr: "तांदूळ" },
      categoryId: category._id, categorySlug: "staples", status: "published",
    });
    const pack = await ProductVariant.create({ productId: product._id, sku: "RICE1", label: "1kg", unit: "kg", packQuantity: 1, pricePaise: 10000, mrpPaise: 12000 });
    variant = String(pack._id);
    await InventoryItem.create({ variantId: pack._id, onHand: 20, reserved: 0 });
    const area = await ServiceArea.create({ key: "fictional", name: "Fictional test zone", pincodes: ["999999"], enabled: true, feePaise: 3000 });
    const home = await Address.create({ customerId: customer, name: "Test", phone: "9000000291", line: "Fictional address only", pin: "999999", areaId: area._id });
    address = String(home._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const place = async (extra: { incognito?: boolean; forId?: string } = {}) => {
    await CartLine.deleteMany({ customerId: customer });
    await CartLine.create({ customerId: customer, variantId: variant, quantity: 1 });
    const id = await checkout(customer, { addressId: address, idempotencyKey: randomUUID(), method: "cod", termsVersion: POLICY_VERSION, ...extra });
    return String(id);
  };
  const listed = async (now = new Date()) =>
    (await Order.find({ customerId: customer, ...shopperSees(now) }).select("_id")).map((order) => String(order._id));

  it("marks the order, and keeps it out of family spend even when the buyer is in a family", async () => {
    const family = await Family.create({ name: "Test family", ownerId: customer, adults: [customer], inviteToken: randomUUID(), children: [] });
    const plain = await Order.findById(await place());
    expect(plain.incognito).toBeUndefined();
    expect(String(plain.familyId)).toBe(String(family._id));
    const quiet = await Order.findById(await place({ incognito: true }));
    expect(quiet.incognito).toBe(true);
    expect(quiet.familyId).toBeUndefined();
    expect(quiet.hiddenAt).toBeUndefined();
  });

  it("stays in the shopper's views while it is open, then leaves them 3 hours after it is cancelled", async () => {
    const id = await place({ incognito: true });
    expect(await listed()).toEqual([id]);
    await cancelOrder(customer, id);
    const ended = await Order.findById(id);
    expect(ended.hiddenAt.getTime() - Date.now()).toBeGreaterThan((PRIVATE_ORDER_HOURS - 0.01) * HOUR);
    expect(ended.hiddenAt.getTime() - Date.now()).toBeLessThanOrEqual(PRIVATE_ORDER_HOURS * HOUR);
    // still there for the next few hours (its order page and the bill), gone after
    expect(await listed(new Date(Date.now() + 2 * HOUR))).toEqual([id]);
    expect(await listed(new Date(Date.now() + 3 * HOUR + 60_000))).toEqual([]);
    // the shop's record is untouched
    expect(await Order.countDocuments({ _id: id })).toBe(1);
  });

  it("starts the same clock when it is delivered or brought back, and never changes an ordinary order", async () => {
    for (const change of [{ deliveryStatus: "delivered" }, { deliveryStatus: "returned" }, { orderStatus: "cancelled" }]) {
      const order = await Order.findById(await place({ incognito: true }));
      order.set(change);
      await order.save();
      expect(order.hiddenAt, JSON.stringify(change)).toBeInstanceOf(Date);
    }
    const ordinary = await Order.findById(await place());
    ordinary.set({ deliveryStatus: "delivered" });
    await ordinary.save();
    expect(ordinary.hiddenAt).toBeUndefined();
    expect(await listed(new Date(Date.now() + 365 * 24 * HOUR))).toEqual([String(ordinary._id)]);
    // the clock starts once: a later save (the cash being reconciled) does not push it back
    const ended = await Order.findOne({ incognito: true, deliveryStatus: "delivered" });
    const first = ended.hiddenAt.getTime();
    ended.set({ codStatus: "collected" });
    await ended.save();
    expect(ended.hiddenAt.getTime()).toBe(first);
  });

  it("cannot be reordered or opened as an invoice by the shopper once it has left their views", async () => {
    const id = await place({ incognito: true });
    await expect(reorder(customer, id)).resolves.toBeTruthy();
    await Order.updateOne({ _id: id }, { $set: { hiddenAt: new Date(Date.now() - 1000) } });
    await expect(reorder(customer, id)).rejects.toThrow("unavailable");
    expect(await invoiceOrder({ id: customer, roles: ["customer"] }, id)).toBeNull();
    // staff still open it
    expect(await invoiceOrder({ id: String(new mongoose.Types.ObjectId()), roles: ["admin"] }, id)).not.toBeNull();
  });

  it("never feeds Buy again, the basket's reminders or 'how did we do' with what was bought", async () => {
    const products = [{ variants: [{ id: variant, available: 5 }] }];
    const id = await place({ incognito: true });
    await Order.updateOne({ _id: id }, { $set: { deliveryStatus: "delivered" } });
    expect(await buyAgain(customer, products)).toEqual([]);
    expect(await buyAgainFor(customer, [])).toEqual([]);
    expect(await pendingFeedbackOrder(customer)).toBeNull();
    // the same order, not incognito, does
    const plain = await place();
    await Order.updateOne({ _id: plain }, { $set: { deliveryStatus: "delivered" } });
    expect(await buyAgain(customer, products)).toHaveLength(1);
    expect((await pendingFeedbackOrder(customer))?.orderId).toBe(plain);
    expect(await Order.countDocuments({ customerId: customer, ...notPrivate })).toBe(1);
  });

  it("messages about it say nothing of the order and stay out of the bell", async () => {
    const quiet = await place({ incognito: true });
    const plain = await place();
    const about = (id: string) => Notification.find({ href: `/account/orders/${id}` }).sort({ createdAt: 1 });
    // what checkout itself sent when each order was placed
    const [placedQuiet] = await about(quiet);
    expect(placedQuiet.quiet).toBe(true);
    expect(`${placedQuiet.title} ${placedQuiet.body}`).toBe("Agarwal Online There is an update on your order.");
    const [placedPlain] = await about(plain);
    expect(placedPlain.quiet).toBeUndefined();
    expect(placedPlain.title).toBe("Order placed");
    // and a later one, as the delivery code sends them
    const out = { userId: customer, type: "delivery" as const, title: "Order AGS-1 is out for delivery", body: "Your Rice is on its way" };
    await notify({ ...out, href: `/account/orders/${quiet}` });
    await notify({ ...out, href: `/account/orders/${plain}` });
    const later = (await about(quiet)).at(-1);
    expect(later.quiet).toBe(true);
    expect(`${later.title} ${later.body}`).not.toMatch(/AGS-1|Rice/);
    expect((await about(plain)).at(-1).title).toBe("Order AGS-1 is out for delivery");
    // a message that is not about an order is left alone
    await notify({ userId: customer, type: "system", title: "Hello", body: "Welcome", href: "/account" });
    // what the bell lists and counts: nothing about the incognito order
    const bell = await Notification.find({ userId: customer, quiet: { $ne: true } });
    expect(bell.map((item) => String(item.href)).sort()).toEqual(["/account", `/account/orders/${plain}`, `/account/orders/${plain}`].sort());
});
});
