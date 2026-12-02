import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

// the shop cache ON, as on the live site (the other suites run with it off): the page's copy of the stock
// may then be out of date, and checkout must not care
vi.hoisted(() => {
  process.env.SHOP_CACHE_SECONDS = "60";
});
import { connectDB } from "../src/lib/db/connect";
import { Category, InventoryItem, Product, ProductVariant, ServiceArea, User } from "../src/lib/db/models";
import { Address, CartLine, Order } from "../src/lib/commerce/models";
import { cancelOrder, checkout } from "../src/lib/commerce/service";
import { shopShelf } from "../src/lib/catalog/queries";
import { POLICY_VERSION } from "../src/lib/legal/version";

const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)("a stale stock count on a page never sells a unit twice", () => {
  const ids: { variant: string; a: string; b: string; addressA: string; addressB: string } = { variant: "", a: "", b: "", addressA: "", addressB: "" };
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4), MOCK_OTP: "true" });
    await connectDB();
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    const [a, b] = await User.create([
      { name: "Buyer A", phone: "9000000191", roles: ["customer"] },
      { name: "Buyer B", phone: "9000000192", roles: ["customer"] },
    ]);
    const category = await Category.create({ slug: "staples", name: { en: "Staples", mr: "धान्य" } });
    const product = await Product.create({
      slug: "rice", name: { en: "Rice", mr: "तांदूळ" }, description: { en: "Rice", mr: "तांदूळ" },
      categoryId: category._id, categorySlug: "staples", status: "published",
    });
    const variant = await ProductVariant.create({ productId: product._id, sku: "LAST", label: "1kg", unit: "kg", packQuantity: 1, pricePaise: 10000, mrpPaise: 12000 });
    await InventoryItem.create({ variantId: variant._id, onHand: 1, reserved: 0 });
    const area = await ServiceArea.create({ key: "fictional", name: "Fictional test zone", pincodes: ["999999"], enabled: true, feePaise: 3000 });
    const [addressA, addressB] = await Address.create([
      { customerId: a._id, name: "A", phone: "9000000191", line: "Fictional address A", pin: "999999", areaId: area._id },
      { customerId: b._id, name: "B", phone: "9000000192", line: "Fictional address B", pin: "999999", areaId: area._id },
    ]);
    await CartLine.create([
      { customerId: a._id, variantId: variant._id, quantity: 1 },
      { customerId: b._id, variantId: variant._id, quantity: 1 },
    ]);
    Object.assign(ids, { variant: String(variant._id), a: String(a._id), b: String(b._id), addressA: String(addressA._id), addressB: String(addressB._id) });
    // writes to the cached collections keep it from keeping a read for two seconds (a transaction may not have committed)
    await new Promise((resolve) => setTimeout(resolve, 2200));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const input = (addressId: string) => ({ addressId, idempotencyKey: randomUUID(), method: "cod", termsVersion: POLICY_VERSION });
  const reserved = async () => (await InventoryItem.findOne({ variantId: ids.variant }))!.reserved;
  const shown = async () => (await shopShelf()).available.get(ids.variant);

  it("takes the last unit once however many ask at once, whatever the page shows, and gives it back on a cancel", async () => {
    // the page's copy of the stock says one is left
    expect(await shown()).toBe(1);
    const results = await Promise.allSettled([checkout(ids.a, input(ids.addressA)), checkout(ids.b, input(ids.addressB))]);
    const won = results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(String(lost[0].reason)).toMatch(/sold out/);
    expect(await reserved()).toBe(1);
    expect(await Order.countDocuments()).toBe(1);

    // the copy on the page has not caught up (it is kept five seconds), and it does not matter
    expect(await shown()).toBe(1);
    const winner = won[0].value;
    const loserIsA = (await Order.findById(winner))!.customerId.toString() === ids.b;
    const [loser, loserAddress] = loserIsA ? [ids.a, ids.addressA] : [ids.b, ids.addressB];
    await expect(checkout(loser, input(loserAddress))).rejects.toThrow(/sold out/);
    expect(await reserved()).toBe(1);

    // a cancelled order gives the unit back, and then the other buyer gets it
    await cancelOrder(String((await Order.findById(winner))!.customerId), winner);
    expect(await reserved()).toBe(0);
    // an owner takes the stock count to zero while the page still shows one: the page's copy does not sell it
    await InventoryItem.updateOne({ variantId: ids.variant }, { $set: { onHand: 0 } });
    expect(await shown()).toBe(1);
    await expect(checkout(loser, input(loserAddress))).rejects.toThrow(/sold out/);
    // and a count put back sells again, exactly once
    await InventoryItem.updateOne({ variantId: ids.variant }, { $set: { onHand: 1 } });
    await expect(checkout(loser, input(loserAddress))).resolves.toBeTruthy();
    expect(await reserved()).toBe(1);
  });
});
