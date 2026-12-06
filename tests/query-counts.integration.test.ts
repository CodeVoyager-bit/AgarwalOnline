import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { Category, InventoryItem, Product, ProductVariant, ServiceArea, User } from "../src/lib/db/models";
import { Address, CartLine, InventoryMovement, InventoryReservation, Order } from "../src/lib/commerce/models";
import { addLinesToBasket, checkout } from "../src/lib/commerce/service";
import { ChatConversation, ChatMessage, ChatReceipt } from "../src/lib/chat/models";
import { unreadCounts } from "../src/lib/chat/service";
import { describeGroups, describeItems } from "../src/lib/lists/service";
import { Provider } from "../src/lib/providers/models";
import { POLICY_VERSION } from "../src/lib/legal/version";

// A list that costs a query for each row is the slow kind: these count the database calls a page's
// data takes and check they stay the same however many rows there are.
const uri = process.env.TEST_MONGODB_URI;
const seen: string[] = [];
async function counting<T>(run: () => Promise<T>) {
  seen.length = 0;
  mongoose.set("debug", (collection: string, method: string) => void seen.push(`${collection}.${method}`));
  try {
    return await run();
  } finally {
    mongoose.set("debug", false);
  }
}
const calls = (collection: string) => seen.filter((call) => call.startsWith(`${collection}.`)).length;

describe.skipIf(!uri)("Queries don't grow with the number of rows", () => {
  let shopper: string;
  let area: { _id: unknown };
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    await Promise.all(
      [User, Category, Product, ProductVariant, InventoryItem, ServiceArea, Address, CartLine, Order, InventoryReservation, InventoryMovement, Provider].map((model) =>
        model.init(),
      ),
    );
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    shopper = String((await User.create({ name: "Asha", phone: "9000000181", roles: ["customer"] }))._id);
    area = await ServiceArea.create({ key: "fictional", name: "Fictional zone", pincodes: ["999999"], enabled: true, feePaise: 3000 });
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  /** `count` products, each with one pack and plenty of stock, some from an approved provider. */
  async function stock(count: number) {
    const category = (await Category.findOne({ slug: "stationery" })) ?? (await Category.create({ slug: "stationery", name: { en: "Stationery", mr: "स्टेशनरी" } }));
    const provider = await Provider.create({ name: "Hill Books", town: "Nagothane", status: "active", slug: `hill-books-${randomUUID().slice(0, 8)}`, createdBy: shopper });
    const variants: string[] = [];
    for (let i = 0; i < count; i++) {
      const product = await Product.create({
        slug: `pen-${i}`,
        name: { en: `Pen ${i}`, mr: `पेन ${i}` },
        description: { en: "Pen", mr: "पेन" },
        categoryId: category._id,
        categorySlug: "stationery",
        status: "published",
        ...(i % 2 ? { providerId: provider._id } : {}),
      });
      const variant = await ProductVariant.create({
        productId: product._id,
        sku: `PEN-${i}`,
        label: "Single",
        unit: "piece",
        packQuantity: 1,
        pricePaise: 1000,
        mrpPaise: 1200,
      });
      await InventoryItem.create({ variantId: variant._id, onHand: 50 });
      variants.push(String(variant._id));
    }
    return variants;
  }

  it("counts unread chat messages in two queries for any number of conversations, and keeps each one's own read mark", async () => {
    const staff = String((await User.create({ name: "Desk", phone: "9000000182", roles: ["customer"] }))._id);
    async function chats(count: number) {
      await Promise.all([ChatConversation, ChatMessage, ChatReceipt].map((model) => model.deleteMany({})));
      const made = [];
      for (let i = 0; i < count; i++) {
        const conversation = await ChatConversation.create({ customerId: shopper, title: `Chat ${i}` });
        // three from the other side (the last an internal note), one of the shopper's own
        await ChatMessage.create([
          { conversationId: conversation._id, senderId: staff, sequence: 1, clientMessageId: `a${i}`, body: "Hello" },
          { conversationId: conversation._id, senderId: shopper, sequence: 2, clientMessageId: `b${i}`, body: "Hi" },
          { conversationId: conversation._id, senderId: staff, sequence: 3, clientMessageId: `c${i}`, body: "Anything else?" },
          { conversationId: conversation._id, senderId: staff, sequence: 4, clientMessageId: `d${i}`, body: "note", internal: true },
        ]);
        // every other chat has been read up to its second message
        if (i % 2) await ChatReceipt.create({ conversationId: conversation._id, userId: shopper, readSequence: 2 });
        made.push(conversation._id);
      }
      return made;
    }
    const few = await chats(2);
    const fewCounts = await counting(() => unreadCounts(shopper, few));
    const fewCalls = seen.length;
    const many = await chats(14);
    const manyCounts = await counting(() => unreadCounts(shopper, many));
    expect(seen.length).toBe(fewCalls);
    expect(seen.length).toBe(2);
    // the shopper never sees internal notes: unread chats have two, read ones (past message 2) one
    expect(many.map((id) => manyCounts.get(String(id)) ?? 0)).toEqual(many.map((_, i) => (i % 2 ? 1 : 2)));
    expect(few.map((id) => fewCounts.get(String(id)) ?? 0)).toEqual([2, 1]);
    // staff count the note too
    const withNotes = await unreadCounts(shopper, many.slice(0, 2), { internal: true });
    expect(withNotes.get(String(many[0]))).toBe(3);
    expect(withNotes.get(String(many[1]))).toBe(2);
    expect((await unreadCounts(shopper, [])).size).toBe(0);
  });

  it("describes any number of boards or kits in four queries, each keeping its own lines", async () => {
    const variants = await stock(6);
    const a = [{ variantId: variants[0], quantity: 2 }, { variantId: variants[1], quantity: 1 }];
    const b = [{ variantId: variants[1], quantity: 3 }];
    const c = [{ variantId: new mongoose.Types.ObjectId(), quantity: 1 }, { variantId: variants[5], quantity: 1 }];
    const [first] = await counting(() => describeGroups([a]));
    const one = seen.length;
    const groups = await counting(() => describeGroups([a, b, c, a, b, c, a, b, c]));
    expect(seen.length).toBe(one);
    expect(seen.length).toBeLessThanOrEqual(4);
    expect(groups.map((rows) => rows.map((row) => `${row.slug}×${row.quantity}`))).toEqual([
      ["pen-0×2", "pen-1×1"],
      ["pen-1×3"],
      ["pen-5×1"], // the unknown pack drops out of its own group only
      ["pen-0×2", "pen-1×1"],
      ["pen-1×3"],
      ["pen-5×1"],
      ["pen-0×2", "pen-1×1"],
      ["pen-1×3"],
      ["pen-5×1"],
    ]);
    expect(await describeItems(a)).toEqual(first);
  });

  it("reads the basket's packs, products and sellers once at checkout, however many lines it has", async () => {
    async function order(lines: number) {
      await Promise.all([CartLine, Order, InventoryReservation, InventoryMovement, Product, ProductVariant, InventoryItem, Provider].map((model) => model.deleteMany({})));
      const variants = await stock(lines);
      await CartLine.create(variants.map((variantId) => ({ customerId: shopper, variantId, quantity: 2 })));
      await Address.deleteMany({});
      const address = await Address.create({ customerId: shopper, name: "Asha", phone: "9000000181", line: "Fictional address", pin: "999999", areaId: area._id });
      const id = await counting(() => checkout(shopper, { addressId: String(address._id), idempotencyKey: randomUUID(), method: "cod", termsVersion: POLICY_VERSION }));
      return { id, variants };
    }
    await order(2);
    const small = { variants: calls("productvariants"), products: calls("products"), providers: calls("providers"), reservations: calls("inventoryreservations"), movements: calls("inventorymovements") };
    const { id, variants } = await order(9);
    expect(calls("productvariants")).toBe(small.variants);
    expect(calls("products")).toBe(small.products);
    expect(calls("providers")).toBe(small.providers);
    expect(calls("inventoryreservations")).toBe(small.reservations);
    expect(calls("inventorymovements")).toBe(small.movements);
    // the stock itself is still taken line by line: that is the oversell guard
    expect(seen.filter((call) => call === "inventoryitems.updateOne").length).toBe(9);
    // and everything is still recorded for each line
    const placed = await Order.findById(id);
    expect(placed.items).toHaveLength(9);
    expect(await InventoryReservation.countDocuments({ orderId: id })).toBe(9);
    expect(await InventoryMovement.countDocuments({ orderId: id, kind: "reserve" })).toBe(9);
    expect((await InventoryItem.findOne({ variantId: variants[4] }))?.reserved).toBe(2);
    expect(await CartLine.countDocuments({ customerId: shopper })).toBe(0);
  });

  it("fills the basket from a list with the same reads whatever its length, topping up and capping like before", async () => {
    const variants = await stock(12);
    await InventoryItem.updateOne({ variantId: variants[3] }, { onHand: 1 });
    await ProductVariant.updateOne({ _id: variants[4] }, { active: false });
    await CartLine.create({ customerId: shopper, variantId: variants[0], quantity: 1 });
    const short = await counting(() => addLinesToBasket(shopper, variants.slice(0, 2).map((variantId) => ({ variantId, quantity: 2 }))));
    const shortCalls = seen.length;
    expect(short).toEqual({ added: 2, skipped: 0 });
    await CartLine.deleteMany({});
    await CartLine.create({ customerId: shopper, variantId: variants[0], quantity: 1 });
    const long = await counting(() => addLinesToBasket(shopper, variants.map((variantId) => ({ variantId, quantity: 2 }))));
    // a few more reads for the longer list's rows, but not five for each: the count stays the same
    expect(seen.length).toBe(shortCalls);
    expect(long).toEqual({ added: 11, skipped: 1 }); // the hidden pack is skipped
    const lines = Object.fromEntries((await CartLine.find({ customerId: shopper })).map((line) => [String(line.variantId), line.quantity]));
    expect(lines[variants[0]]).toBe(3); // topped up: 1 already + 2
    expect(lines[variants[3]]).toBe(1); // capped at the stock left
    expect(lines[variants[4]]).toBeUndefined();
    expect(Object.keys(lines)).toHaveLength(11);
    // a pack listed twice adds up
    await CartLine.deleteMany({});
    await addLinesToBasket(shopper, [{ variantId: variants[1], quantity: 2 }, { variantId: variants[1], quantity: 3 }]);
    expect((await CartLine.findOne({ customerId: shopper, variantId: variants[1] }))?.quantity).toBe(5);
    // "at least" keeps what is there when it is already more
    await addLinesToBasket(shopper, [{ variantId: variants[1], quantity: 2 }], { atLeast: true });
    expect((await CartLine.findOne({ customerId: shopper, variantId: variants[1] }))?.quantity).toBe(5);
  });
});
