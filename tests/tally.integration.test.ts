import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, Product, ProductVariant, User } from "../src/lib/db/models";
import { Order, SystemSetting } from "../src/lib/commerce/models";
import { setBillTo } from "../src/lib/commerce/bill";
import { CODCollection } from "../src/lib/operations/models";
import { Refund } from "../src/lib/payments/models";
import { makeTallyFile, tallyFile, tallyOverview } from "../src/lib/tally/service";
import { saveTallySettings, tallySettings } from "../src/lib/tally/settings";

const uri = process.env.TEST_MONGODB_URI;
const LEDGERS = { startDate: "2026-12-10", cash: "Cash", bank: "HDFC Bank", delivery: "", sales5: "Sales 5%", cgst5: "CGST 2.5%", sgst5: "SGST 2.5%" };

describe.skipIf(!uri)("Bills into Tally", () => {
  let owner: string, staff: string, customer: string, named: string, unnamed: string;
  let sequence = 0;
  /** A delivered order for one pack, billed on a day in India. */
  const bill = async (variantId: string, day: string, more: Record<string, unknown> = {}) => {
    sequence += 1;
    const order = await Order.create({
      customerId: customer,
      number: `AGS-${day.replaceAll("-", "")}-${String(sequence).padStart(5, "0")}`,
      idempotencyKey: `tally-${sequence}`,
      items: [{ variantId, name: "Toy car", label: "1 piece", quantity: 1, pricePaise: 10500, linePaise: 10500, billed: { mrpPaise: 12000, gstRatePercent: 5 } }],
      address: { name: "Asha Patil" },
      paymentMethod: "cod",
      paymentStatus: "paid",
      orderStatus: "confirmed",
      deliveryStatus: "delivered",
      subtotalPaise: 10500,
      deliveryPaise: 0,
      totalPaise: 10500,
      bill: { issuedAt: new Date(`${day}T12:00:00+05:30`), seller: { legalName: "Agarwal", gstin: "27AAAAA0000A1Z5" } },
      ...more,
    });
    return String(order._id);
  };
  const numbersIn = (xml: string) => [...xml.matchAll(/<VOUCHERNUMBER>(.+?)</g)].map((match) => match[1]);

  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    for (const model of [User, Order, Product, ProductVariant, CODCollection, Refund, AuditLog, SystemSetting]) await model.init();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    owner = String((await User.create({ name: "Owner", phone: "9000000701", roles: ["customer", "super-admin"] }))._id);
    staff = String((await User.create({ name: "Staff", phone: "9000000702", roles: ["customer", "admin"] }))._id);
    customer = String((await User.create({ name: "Asha", phone: "9000000703", roles: ["customer"] }))._id);
    const product = await Product.create({
      slug: "toy-car",
      name: { en: "Toy car", mr: "गाडी" },
      description: { en: "Toy car", mr: "गाडी" },
      categoryId: new mongoose.Types.ObjectId(),
      categorySlug: "toys",
      status: "published",
      gstRatePercent: 5,
    });
    const pack = (sku: string, tallyName?: string) =>
      ProductVariant.create({ productId: product._id, sku, label: "1 piece", unit: "piece", packQuantity: 1, pricePaise: 10500, mrpPaise: 12000, tallyName });
    named = String((await pack("TOY-1", "Toy Car"))._id);
    unnamed = String((await pack("TOY-2"))._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("starts from the day the owner chose, so bills already typed in aren't sent again", async () => {
    await bill(named, "2026-12-09");
    await bill(named, "2026-12-10");
    expect((await tallyOverview("2026-12")).settings).toBeNull();
    await expect(makeTallyFile(owner)).rejects.toThrow("Fill in the Tally ledger names first.");
    await saveTallySettings(owner, LEDGERS);
    const { bills, fileAt } = await makeTallyFile(owner);
    expect(bills).toBe(1);
    expect(numbersIn((await tallyFile(owner, fileAt))!.xml)[0]).toMatch(/^20261210-/);
  });

  it("puts a bill in one file only, and one that waited in the next", async () => {
    await saveTallySettings(owner, LEDGERS);
    await bill(named, "2026-12-11");
    const held = await bill(unnamed, "2026-12-11");
    // still on its way: no bill yet
    await bill(named, "2026-12-12", { deliveryStatus: "out-for-delivery", bill: {} });
    const before = await tallyOverview("2026-12");
    expect([before.ready.length, before.held, before.unnamed]).toEqual([1, 1, 1]);
    expect(before.waiting).toMatchObject([{ name: "Toy car, 1 piece", packId: unnamed, bills: 1 }]);

    const first = await makeTallyFile(owner);
    expect(first.bills).toBe(1);
    await expect(makeTallyFile(owner)).rejects.toThrow("No bills are ready");
    await ProductVariant.updateOne({ _id: unnamed }, { $set: { tallyName: "Toy Car Red" } });
    const second = await makeTallyFile(owner);
    expect(second.bills).toBe(1);

    // drawing a file again gives the same bills, and changes nothing
    const [one, again, two] = [await tallyFile(owner, first.fileAt), await tallyFile(owner, first.fileAt), await tallyFile(owner, second.fileAt)];
    expect(again).toEqual(one);
    expect(two!.xml).toContain(`REMOTEID="agarwal-online-${held}"`);
    expect(one!.xml).not.toContain(held);
    const after = await tallyOverview("2026-12");
    expect(after.files.map((file) => [file.fileAt.getTime(), file.bills, file.totalPaise])).toEqual([
      [second.fileAt.getTime(), 1, 10500],
      [first.fileAt.getTime(), 1, 10500],
    ]);
    expect(await AuditLog.countDocuments({ action: "tally.file" })).toBe(2);
  });

  it("never puts a bill in two files when the button is tapped twice", async () => {
    await saveTallySettings(owner, LEDGERS);
    for (let n = 0; n < 20; n += 1) await bill(named, "2026-12-11");
    const made = await Promise.allSettled([makeTallyFile(owner), makeTallyFile(owner)]);
    expect(made.reduce((sum, result) => sum + (result.status === "fulfilled" ? result.value.bills : 0), 0)).toBe(20);
    expect((await tallyOverview("2026-12")).files.reduce((sum, file) => sum + file.bills, 0)).toBe(20);
  });

  it("sends UPI at the door to the bank ledger", async () => {
    await saveTallySettings(owner, LEDGERS);
    const paid = await bill(named, "2026-12-11");
    await CODCollection.create({ orderId: paid, collectorId: staff, expectedPaise: 10500, collectedPaise: 10500, collectedAt: new Date(), method: "upi" });
    const { fileAt } = await makeTallyFile(owner);
    expect((await tallyFile(owner, fileAt))!.xml).toContain("<PARTYLEDGERNAME>HDFC Bank</PARTYLEDGERNAME>");
  });

  it("won't hand over an old file with a bill missing", async () => {
    await saveTallySettings(owner, LEDGERS);
    await bill(named, "2026-12-11");
    const { fileAt } = await makeTallyFile(owner);
    await ProductVariant.updateOne({ _id: named }, { $unset: { tallyName: 1 } });
    await expect(tallyFile(owner, fileAt)).rejects.toThrow(/^This file can’t be made again yet\. Bill 20261211-\d+: Toy car, 1 piece has no name in Tally\.$/);
    expect(await tallyFile(owner, new Date(0))).toBeNull();
  });

  it("lists what has to be typed by hand, in its own month", async () => {
    await saveTallySettings(owner, LEDGERS);
    const unrated = await bill(named, "2026-12-11", {
      items: [{ variantId: named, name: "Toy car", label: "1 piece", quantity: 1, pricePaise: 10500, linePaise: 10500, billed: { mrpPaise: 12000 } }],
    });
    const renamed = await bill(named, "2026-12-12");
    await makeTallyFile(owner);
    await setBillTo(staff, { orderId: renamed, name: "Patil Stores", gstin: "" });
    // money back on a billed order, and on one that was called off before it had a bill
    const month = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
    const called = await bill(named, "2026-12-12", { deliveryStatus: "unassigned", orderStatus: "cancelled", bill: {} });
    for (const orderId of [renamed, called])
      await Refund.create({ orderId, requestedBy: owner, amountPaise: 2500, reason: "Damaged", mode: "manual", status: "processed" });

    const december = (await tallyOverview("2026-12")).byHand.filter((row) => !row.key.startsWith("refund"));
    expect(december.map((row) => [row.orderId, row.what])).toEqual([
      [unrated, "Given with no GST rate for Toy car"],
      [renamed, expect.stringMatching(/^In Tally as 20261212-\d+; given again as 20261212-\d+R1 to Patil Stores\./)],
    ]);
    const refunds = (await tallyOverview(month)).byHand.filter((row) => row.key.startsWith("refund"));
    expect(refunds.map((row) => [row.orderId, row.paise])).toEqual([[renamed, 2500]]);
    expect((await tallyOverview("2026-11")).byHand).toEqual([]);
  });

  it("is the owner's alone", async () => {
    await expect(saveTallySettings(staff, LEDGERS)).rejects.toThrow("FORBIDDEN");
    await saveTallySettings(owner, LEDGERS);
    await bill(named, "2026-12-11");
    await expect(makeTallyFile(staff)).rejects.toThrow("FORBIDDEN");
    const { fileAt } = await makeTallyFile(owner);
    await expect(tallyFile(staff, fileAt)).rejects.toThrow("FORBIDDEN");
    // blank names are left out, and the change is in the audit trail
    expect(await tallySettings()).toEqual({ startDate: "2026-12-10", cash: "Cash", bank: "HDFC Bank", sales5: "Sales 5%", cgst5: "CGST 2.5%", sgst5: "SGST 2.5%" });
    expect(await AuditLog.countDocuments({ action: "tally.settings" })).toBe(1);
  });
});
