import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { mayUseTally } from "../src/lib/auth/permissions";
import { setProductTax, setTallyName } from "../src/lib/catalog/manage";
import { Order, SystemSetting } from "../src/lib/commerce/models";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, Product, ProductVariant, User } from "../src/lib/db/models";
import { deleteAccount } from "../src/lib/profile/delete-account";
import { updateStaff } from "../src/lib/staff/service";
import { giveTallyAccess, removeTallyAccess, tallyUser } from "../src/lib/tally/access";
import { makeTallyFile, tallyBill, tallyNames } from "../src/lib/tally/service";
import { saveTallySettings } from "../src/lib/tally/settings";
import { isTallyHost, tallyOrigin } from "../src/lib/tally/site";

const uri = process.env.TEST_MONGODB_URI;

it("lives at tally.<the shop's domain>", () => {
  expect(tallyOrigin("https://agarwalonline.in")).toBe("https://tally.agarwalonline.in");
  expect(tallyOrigin("https://www.agarwalonline.in")).toBe("https://tally.agarwalonline.in");
  expect(tallyOrigin("http://127.0.0.1:3000")).toBe("http://tally.localhost:3000");
  expect(["tally.agarwalonline.in", "Tally.localhost:3000"].every(isTallyHost)).toBe(true);
  expect(["agarwalonline.in", "wholesaler.agarwalonline.in", "nottally.agarwalonline.in", undefined].some(isTallyHost)).toBe(false);
});

describe.skipIf(!uri)("Who may open Tally", () => {
  let owner: string, admin: string, customer: string, product: string, pack: string;
  const allowed = async (id: string) => mayUseTally((await User.findById(id).select("roles tallyAccessAt").lean())!);

  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    await Promise.all([User.init(), AuditLog.init(), Order.init(), Product.init(), ProductVariant.init(), SystemSetting.init()]);
  }, 60_000);
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    const person = async (name: string, phone: string, ...roles: string[]) =>
      String((await User.create({ name, phone, email: `${phone}@example.test`, roles: ["customer", ...roles] }))._id);
    owner = await person("Owner", "9000000701", "super-admin");
    admin = await person("Anil", "9000000702", "admin");
    customer = await person("Asha", "9000000703");
    const toy = await Product.create({
      slug: "toy-car",
      name: { en: "Toy car", mr: "गाडी" },
      description: { en: "Toy car", mr: "गाडी" },
      categoryId: new mongoose.Types.ObjectId(),
      categorySlug: "toys",
      status: "published",
    });
    product = String(toy._id);
    pack = String((await ProductVariant.create({ productId: toy._id, sku: "TOY-1", label: "1 piece", unit: "piece", packQuantity: 1, pricePaise: 10500, mrpPaise: 12000 }))._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("is given to an admin or a customer without touching their role, and taken away at once", async () => {
    expect([await allowed(owner), await allowed(admin), await allowed(customer)]).toEqual([true, false, false]);
    expect(await giveTallyAccess(owner, { phone: "9000000702" })).toEqual({ name: "Anil", created: false });
    await giveTallyAccess(owner, { phone: "9000000703", name: "" });
    expect([await allowed(admin), await allowed(customer)]).toEqual([true, true]);
    expect((await User.findById(admin))!.roles).toEqual(["customer", "admin"]);
    expect((await User.findById(customer))!.roles).toEqual(["customer"]);
    // giving it twice changes nothing
    await giveTallyAccess(owner, { phone: "9000000703" });
    expect(await AuditLog.countDocuments({ action: "tally.access-give" })).toBe(2);

    // an admin who becomes a plain customer keeps it, and the owner is told so
    const kept = await updateStaff(owner, { staffId: admin, name: "Anil", email: "", phone: "", role: "customer", active: true, password: "" });
    expect(kept.tally).toBe(true);
    await tallyUser(admin);
    await removeTallyAccess(owner, { userId: admin });
    await expect(tallyUser(admin)).rejects.toThrow("FORBIDDEN");
    expect(await allowed(customer)).toBe(true);
  });

  it("makes an account for a new number once it has a name, with no password", async () => {
    await expect(giveTallyAccess(owner, { phone: "9000000710" })).rejects.toThrow("No account has this number yet");
    expect(await giveTallyAccess(owner, { phone: "9000000710", name: "Ravi Accountant" })).toEqual({ name: "Ravi Accountant", created: true });
    const made = (await User.findOne({ phone: "9000000710" }).select("+passwordHash"))!;
    expect([made.roles, made.passwordHash, made.active]).toEqual([["customer"], undefined, true]);
    await tallyUser(String(made._id));
    // and for the next one: the sign-in library's own index allows only one account without an email
    await User.collection.createIndex({ email: 1 }, { unique: true, name: "users_email_uidx" });
    await User.create({ name: "Deleted customer", active: false });
    expect(await giveTallyAccess(owner, { phone: "9000000711", name: "Second Accountant" })).toEqual({ name: "Second Accountant", created: true });
    await User.collection.dropIndex("users_email_uidx");
  });

  it("can only be given or taken away by an owner", async () => {
    await giveTallyAccess(owner, { phone: "9000000702" });
    for (const actor of [admin, customer]) {
      await expect(giveTallyAccess(actor, { phone: "9000000703" })).rejects.toThrow("FORBIDDEN");
      await expect(removeTallyAccess(actor, { userId: admin })).rejects.toThrow("FORBIDDEN");
    }
    expect([await allowed(admin), await allowed(customer)]).toEqual([true, false]);
  });

  it("stops with a paused or deleted account", async () => {
    await giveTallyAccess(owner, { phone: "9000000702" });
    await User.updateOne({ _id: admin }, { active: false });
    await expect(tallyUser(admin)).rejects.toThrow("UNAUTHENTICATED");
    await User.updateOne({ _id: customer }, { active: false });
    await expect(giveTallyAccess(owner, { phone: "9000000703" })).rejects.toThrow("This account is paused");
    await User.updateOne({ _id: customer }, { active: true });
    await giveTallyAccess(owner, { phone: "9000000703" });
    await deleteAccount(customer);
    expect((await User.findById(customer))!.tallyAccessAt).toBeUndefined();
  });

  it("opens Tally's own work and nothing else of the shop", async () => {
    await expect(saveTallySettings(customer, { startDate: "2026-12-10" })).rejects.toThrow("FORBIDDEN");
    await expect(setTallyName(admin, { variantId: pack, tallyName: "Toy Car" })).rejects.toThrow("FORBIDDEN");
    await expect(makeTallyFile(customer)).rejects.toThrow("FORBIDDEN");
    await giveTallyAccess(owner, { phone: "9000000703" });
    await saveTallySettings(customer, { startDate: "2026-12-10", cash: "Cash" });
    await setTallyName(customer, { variantId: pack, tallyName: "Toy Car" });
    await expect(makeTallyFile(customer)).rejects.toThrow("No bills are ready");
    // a GST rate prints on customers' bills: still the owner's
    await expect(setProductTax(customer, { productId: product, gstRatePercent: 5 })).rejects.toThrow("FORBIDDEN");
  });

  it("lists the items to name, and shows a bill without the buyer's phone or address", async () => {
    const list = async (show: Parameters<typeof tallyNames>[0]["show"], q = "") => (await tallyNames({ q, show })).rows.map((row) => row.sku);
    expect([await list("missing"), await list("unrated"), await list("waiting"), await list("all", "car toy-1"), await list("all", "bus")]).toEqual([["TOY-1"], ["TOY-1"], [], ["TOY-1"], []]);
    await saveTallySettings(owner, { startDate: "2026-12-10", cash: "Cash", sales18: "Sales 18%", cgst18: "CGST 9%", sgst18: "SGST 9%", delivery: "Delivery" });
    const order = await Order.create({
      customerId: customer,
      number: "AGS-20261211-00001",
      idempotencyKey: "tally-access",
      items: [{ variantId: pack, name: "Toy car", label: "1 piece", quantity: 2, pricePaise: 11800, linePaise: 23600, billed: { mrpPaise: 12000, gstRatePercent: 18, hsnCode: "9503" } }],
      address: { name: "Asha Patil", phone: "9123456780", line: "12 Station Road", pin: "402106" },
      paymentMethod: "cod",
      paymentStatus: "paid",
      orderStatus: "confirmed",
      deliveryStatus: "delivered",
      subtotalPaise: 23600,
      deliveryPaise: 2360,
      totalPaise: 25960,
      bill: { issuedAt: new Date("2026-12-11T12:00:00+05:30"), seller: { legalName: "Agarwal", gstin: "27AAAAA0000A1Z5" } },
    });
    expect(await list("waiting")).toEqual(["TOY-1"]);
    const bill = (await tallyBill(String(order._id)))!;
    expect(bill).toMatchObject({ buyer: "Asha Patil", paidBy: "in cash", totalPaise: 25960, lines: [{ name: "Toy car, 1 piece", hsn: "9503", rate: 18, quantity: 2, paise: 20000 }] });
    expect(bill.totals).toEqual([{ label: "Delivery, before GST", paise: 2000 }, { label: "CGST 9%", paise: 1980 }, { label: "SGST 9%", paise: 1980 }]);
    expect(bill.lines.concat().reduce((sum, line) => sum + line.paise, 0) + bill.totals.reduce((sum, part) => sum + part.paise, 0)).toBe(bill.totalPaise);
    expect(JSON.stringify(bill)).not.toMatch(/9123456780|Station Road|402106/);
    expect(await tallyBill(new mongoose.Types.ObjectId().toString())).toBeNull();
    expect(await tallyBill("nonsense")).toBeNull();
  });
});
