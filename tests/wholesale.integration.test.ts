import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, User } from "../src/lib/db/models";
import { Order, SystemSetting } from "../src/lib/commerce/models";
import { WholesaleBill, WholesaleInvite, WholesaleItem, WholesaleKhata, WholesaleOrder, WholesaleShop, WholesaleShopRate } from "../src/lib/wholesale/models";
import { cancelBill, dayTotal, lastRates, makeBill, makeReturn, markWrong, today } from "../src/lib/wholesale/bills";
import { newDraft, readDraft, type CounterData } from "../src/lib/wholesale/counter";
import { itemList, saveItem } from "../src/lib/wholesale/items";
import { addEntry, khataOf } from "../src/lib/wholesale/khata-service";
import { addOrder, agreeOrder, answerOrder, orderById, orderTotal, sendOrder, wantedList } from "../src/lib/wholesale/orders";
import { paperHtml } from "../src/lib/wholesale/paper";
import { decideShop, saveShop, saveShopRate, saveTerms, shopById, shopList, shopOf } from "../src/lib/wholesale/shops";
import { askForShop, inviteByCode, makeInvite, takeInvitation } from "../src/lib/wholesale/invites";
import { clearTestData, keepItems } from "../src/lib/wholesale/clear";
import { testCounts } from "../src/lib/wholesale/switches";
import { absorbGoogleAccount } from "../src/lib/auth/merge";
import { deleteAccount, deleteBlocker } from "../src/lib/profile/delete-account";
import { auditRecords, auditSearch } from "../src/lib/audit-records";

vi.mock("server-only", () => ({}));
const uri = process.env.TEST_MONGODB_URI;
const uuid = () => crypto.randomUUID();
describe.skipIf(!uri)("Wholesale, against a database", () => {
  let owner: string, admin: string, counter: string;
  const mode = (value: "off" | "testing" | "live", more = {}) =>
    SystemSetting.updateOne({ key: "shop-wholesale" }, { $set: { value: { mode: value, open: value === "live", ...more } } }, { upsert: true });
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4), SHOP_CACHE_SECONDS: "0" });
    await connectDB();
    for (const model of [WholesaleBill, WholesaleInvite, WholesaleItem, WholesaleKhata, WholesaleOrder, WholesaleShop, WholesaleShopRate]) await model.init();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    const make = async (name: string, phone: string, role: string) => String((await User.create({ name, phone, phoneVerified: true, roles: [role] }))._id);
    [owner, admin, counter] = [await make("Owner", "9000000001", "super-admin"), await make("Admin", "9000000002", "admin"), await make("Ravi", "9000000003", "counter")];
    await mode("live");
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const item = async (more = {}) =>
    (await saveItem(owner, null, { name: "Reynolds pens", unit: "dozen", step: 1, mrpPaise: 12000, slabs: [{ minQuantity: 1, pricePaise: 10000 }, { minQuantity: 10, pricePaise: 9500 }], gstRatePercent: 18, hsnCode: "9608", ...more })).id;
  const shop = async (more = {}, terms: { limit?: number; days?: number; discount?: number } = {}) => {
    const { id } = await saveShop(owner, null, { name: "Sai Stationery", phones: "9820012345", address: "Main Road", town: "Pen", ...more });
    if (Object.keys(terms).length) await saveTerms(owner, { shopId: id, creditLimitPaise: terms.limit ?? 0, creditDays: terms.days ?? 15, discountPercent: terms.discount ?? 0 });
    return id;
  };
  const line = (itemId: string, quantity: number, ratePaise: number, more = {}) => ({ itemId, name: "Reynolds pens", quantity, ratePaise, ...more });
  const bill = (by: string, input: Record<string, unknown>) => makeBill(by, { requestId: uuid(), ...input });

  describe("billing", () => {
    it("bills a walk-in for cash, numbered from 1, with the facts of the item kept on it", async () => {
      const pens = await item();
      const made = await bill(counter, { lines: [line(pens, 2, 10000)], paid: [{ method: "cash", amountPaise: 20000 }], totalPaise: 20000 });
      expect(made).toMatchObject({ totalPaise: 20000, udhaarPaise: 0, byName: "Ravi", test: false });
      expect(made.number).toMatch(/^W\/\d\d-\d\d\/00001$/);
      expect(made.lines[0]).toMatchObject({ hsnCode: "9608", gstRatePercent: 18, mrpPaise: 12000, normalPaise: 10000, unit: "dozen" });
      const html = await paperHtml(made);
      expect(html).toContain("2 DOZ");
      expect(html).toContain("Cash ₹200.00");
      expect(html).not.toContain("Delivery");
    });
    it("makes one bill of the same request, however often and however close together it comes", async () => {
      const pens = await item();
      const input = { requestId: uuid(), lines: [line(pens, 1, 10000)], paid: [{ method: "upi", amountPaise: 10000 }], totalPaise: 10000 };
      const made = await Promise.all([1, 2, 3, 4].map(() => makeBill(counter, input)));
      expect(new Set(made.map((one) => one.number)).size).toBe(1);
      expect(await WholesaleBill.countDocuments()).toBe(1);
      // changed on the page after the first try got through: said, not silently dropped
      await expect(makeBill(counter, { ...input, lines: [line(pens, 2, 10000)], paid: [{ method: "upi", amountPaise: 20000 }], totalPaise: 20000 })).rejects.toThrow(/already saved as/);
    });
    it("gives bills made at the same moment different numbers, with no gap", async () => {
      const pens = await item();
      const made = await Promise.all(Array.from({ length: 6 }, () => bill(counter, { lines: [line(pens, 1, 10000)], paid: [{ method: "cash", amountPaise: 10000 }], totalPaise: 10000 })));
      expect(made.map((one) => Number(one.number.slice(-5))).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    });
    it("refuses a total that differs, a rate over MRP, and a typed item without GST", async () => {
      const pens = await item();
      await expect(bill(owner, { lines: [line(pens, 1, 10000)], paid: [], totalPaise: 9900 })).rejects.toThrow(/total here is/);
      await expect(bill(owner, { lines: [line(pens, 1, 12100)], paid: [{ method: "cash", amountPaise: 12100 }], totalPaise: 12100 })).rejects.toThrow(/above the MRP/);
      await expect(bill(owner, { lines: [{ name: "Chart paper", quantity: 1, ratePaise: 1000 }], paid: [{ method: "cash", amountPaise: 1000 }], totalPaise: 1000 })).rejects.toThrow(/GST rate/);
      expect(await WholesaleBill.countDocuments()).toBe(0);
    });
    it("holds staff to the limit on a line and on the whole bill, and lets the owner go under it", async () => {
      const pens = await item();
      const low = { lines: [line(pens, 1, 8900)], paid: [{ method: "cash", amountPaise: 8900 }], totalPaise: 8900 };
      await expect(bill(counter, low)).rejects.toThrow(/lowest you can give is ₹90/);
      await expect(bill(admin, { ...low, lines: [line(pens, 1, 9000)], lessPaise: 500, paid: [{ method: "cash", amountPaise: 8500 }], totalPaise: 8500 })).rejects.toThrow(/already the lowest/);
      expect((await bill(owner, low)).totalPaise).toBe(8900);
      // a lower rate the owner saved for this shop is allowed for everyone
      const sai = await shop();
      await saveShopRate(owner, { shopId: sai, itemId: pens, ratePaise: 7000 });
      expect((await bill(counter, { shopId: sai, lines: [line(pens, 1, 7000)], paid: [{ method: "cash", amountPaise: 7000 }], totalPaise: 7000 })).lines[0].usualPaise).toBe(7000);
    });
    it("never lets a walk-in leave owing, or anyone pay too much", async () => {
      const pens = await item();
      await expect(bill(owner, { lines: [line(pens, 1, 10000)], paid: [], totalPaise: 10000 })).rejects.toThrow(/pays in full/);
      await expect(bill(owner, { lines: [line(pens, 1, 10000)], paid: [{ method: "cash", amountPaise: 10100 }], totalPaise: 10000 })).rejects.toThrow(/More was paid/);
    });
    it("stops cash of two lakh in a day, across bills and khata payments", async () => {
      const big = await item({ name: "Copier", mrpPaise: undefined, slabs: [{ minQuantity: 1, pricePaise: 120_000_00 }] });
      const sai = await shop({ gstin: "27AAPFU0939F1ZV" });
      const one = () => bill(owner, { shopId: sai, lines: [line(big, 1, 120_000_00)], paid: [{ method: "cash", amountPaise: 120_000_00 }], totalPaise: 120_000_00 });
      await one();
      await expect(one()).rejects.toThrow(/2,00,000/);
      await expect(addEntry(owner, { shopId: sai, requestId: uuid(), kind: "payment", method: "cash", amountPaise: 80_000_00 })).rejects.toThrow(/2,00,000/);
      await addEntry(owner, { shopId: sai, requestId: uuid(), kind: "payment", method: "upi", amountPaise: 80_000_00 });
    });
    it("asks for a name and address from ₹50,000, and waits for the CA on another state's GSTIN", async () => {
      const big = await item({ name: "Copier", mrpPaise: undefined, slabs: [{ minQuantity: 1, pricePaise: 50_000_00 }] });
      const input = { lines: [line(big, 1, 50_000_00)], paid: [{ method: "bank", amountPaise: 50_000_00 }], totalPaise: 50_000_00 };
      await expect(bill(owner, input)).rejects.toThrow(/name and address/);
      expect((await bill(owner, { ...input, buyer: { name: "Asha Traders", address: "Roha" } })).buyer.name).toBe("Asha Traders");
      await expect(bill(owner, { ...input, buyer: { name: "Gujarat Traders", address: "Surat", gstin: "24AAACC1206D1ZM" } })).rejects.toThrow(/another state/);
    });
    it("is nobody's but staff's, and nothing is made while wholesale is Off", async () => {
      const pens = await item();
      const customer = String((await User.create({ name: "Priya", phone: "9000000009", roles: ["customer"] }))._id);
      const input = { lines: [line(pens, 1, 10000)], paid: [{ method: "cash", amountPaise: 10000 }], totalPaise: 10000 };
      await expect(bill(customer, input)).rejects.toThrow("FORBIDDEN");
      await expect(saveShopRate(admin, { shopId: customer, itemId: pens, ratePaise: 1 })).rejects.toThrow("FORBIDDEN");
      await expect(saveItem(counter, null, {})).rejects.toThrow("FORBIDDEN");
      await mode("off");
      await expect(bill(owner, input)).rejects.toThrow(/switched off/);
    });
    it("shows the same total on the screen as the server works out", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100_000, discount: 3 });
      const data: CounterData = { items: await itemList({ limits: true }), shops: await shopList(), limitPercent: 10, owner: false, manager: false, test: false };
      const draft = newDraft({ shopId: sai, pay: "split", parts: { cash: "500", upi: "", bank: "" }, less: "7.50", lines: [{ key: "a", itemId: pens, name: "Reynolds pens", unit: "dozen", quantity: "11", rate: null, gst: "", keep: false }] });
      const now = readDraft(draft, data, { shop: (await shopById(sai))!, rates: {}, last: {}, owedPaise: 0, latePaise: 0 });
      expect(now.problem).toBeNull();
      expect(now.lines[0].ratePaise).toBe(9215);
      const made = await makeBill(counter, now.input);
      expect(made).toMatchObject({ totalPaise: now.sums.totalPaise, udhaarPaise: now.udhaarPaise, roundPaise: now.sums.roundPaise });
      expect((await lastRates(sai))[pens].ratePaise).toBe(9215);
    });
  });

  describe("udhaar and the khata", () => {
    it("keeps to the limit, even with two bills at once", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 15000 });
      const udhaar = () => bill(counter, { shopId: sai, lines: [line(pens, 1, 10000)], paid: [], totalPaise: 10000 });
      const tries = await Promise.allSettled([udhaar(), udhaar()]);
      expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      expect(String((tries.find((one) => one.status === "rejected") as PromiseRejectedResult).reason)).toContain("Over the udhaar limit: ₹50 is left");
      expect((await khataOf(sai)).state.owedPaise).toBe(10000);
    });
    it("lets one bill over the limit when the owner allows it, and only one", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 5000 });
      const udhaar = () => bill(counter, { shopId: sai, lines: [line(pens, 1, 10000)], paid: [], totalPaise: 10000 });
      await expect(udhaar()).rejects.toThrow(/Over the udhaar limit/);
      await saveTerms(owner, { shopId: sai, creditLimitPaise: 5000, creditDays: 15, discountPercent: 0, allowNext: "on" });
      await udhaar();
      await expect(udhaar()).rejects.toThrow(/Over the udhaar limit/);
    });
    it("takes a payment once however often it is tapped, and clears the oldest bill", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100000 });
      for (let n = 0; n < 2; n++) await bill(counter, { shopId: sai, lines: [line(pens, 1, 10000)], paid: [], totalPaise: 10000 });
      const pay = { shopId: sai, requestId: uuid(), kind: "payment", method: "upi", amountPaise: 12000 };
      await Promise.all([addEntry(counter, pay), addEntry(counter, pay)]);
      const { state } = await khataOf(sai);
      expect(state.owedPaise).toBe(8000);
      expect(state.open).toHaveLength(1);
      await expect(addEntry(counter, { ...pay, requestId: uuid(), kind: "less", note: "for a friend" })).rejects.toThrow("FORBIDDEN");
    });
    it("takes goods back at the billed rate, less their share of the discount, never more than were sold", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100000 });
      const sold = await bill(owner, { shopId: sai, lines: [line(pens, 4, 10000)], lessPaise: 4000, paid: [], totalPaise: 36000 });
      const back = (quantity: number, how = "khata") => makeReturn(counter, { requestId: uuid(), billId: sold.id, lines: [{ lineId: sold.lines[0].id, quantity }], back: how });
      const paper = await back(1);
      expect(paper).toMatchObject({ kind: "return", totalPaise: 9000, udhaarPaise: 9000, returnOfNumber: sold.number });
      expect(paper.number).toMatch(/^WR\/\d\d-\d\d\/00001$/);
      expect((await khataOf(sai)).state.owedPaise).toBe(27000);
      const both = await Promise.allSettled([back(2), back(2)]);
      expect(both.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      await expect(cancelBill(owner, { billId: sold.id, reason: "Wrong shop" })).rejects.toThrow(/Cancel the return first/);
      expect(await paperHtml(paper)).toContain("Credit note");
    });
    it("lets only an owner cancel; the khata is put right and the number stays used", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100000 });
      const made = await bill(counter, { shopId: sai, lines: [line(pens, 2, 10000)], paid: [{ method: "cash", amountPaise: 5000 }], totalPaise: 20000 });
      await expect(cancelBill(counter, { billId: made.id, reason: "Wrong shop" })).rejects.toThrow("FORBIDDEN");
      await markWrong(counter, { billId: made.id, reason: "Wrong shop" });
      expect((await dayTotal(today())).wrongPaise).toBe(20000);
      await cancelBill(owner, { billId: made.id, reason: "Wrong shop" });
      expect((await khataOf(sai)).state.owedPaise).toBe(0);
      expect(await dayTotal(today())).toMatchObject({ bills: 0, salesPaise: 0, takenPaise: 0 });
      expect((await bill(counter, { lines: [line(pens, 1, 10000)], paid: [{ method: "cash", amountPaise: 10000 }], totalPaise: 10000 })).number).toMatch(/00002$/);
    });
    it("counts each rupee of the day once", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100000 });
      await bill(counter, { shopId: sai, lines: [line(pens, 3, 10000)], paid: [{ method: "cash", amountPaise: 10000 }], totalPaise: 30000 });
      await addEntry(admin, { shopId: sai, requestId: uuid(), kind: "payment", method: "upi", amountPaise: 5000 });
      expect(await dayTotal(today())).toMatchObject({ bills: 1, salesPaise: 30000, udhaarPaise: 20000, laterPaise: 5000, takenPaise: 15000, ways: { cash: 10000, upi: 5000, bank: 0 } });
    });
  });

  describe("orders", () => {
    const send = async (shopId: string, lines: object[], more = {}) => sendOrder(owner, (await shopById(shopId))!, "live", { requestId: uuid(), lines, ...more });
    it("goes from the shop's phone to the bill", async () => {
      const [pens, books] = [await item({ step: 2, slabs: [{ minQuantity: 2, pricePaise: 10000 }] }), await item({ name: "Notebooks" })];
      const sai = await shop({}, { limit: 1_000_000 });
      await expect(send(sai, [{ itemId: pens, quantity: 3 }])).rejects.toThrow(/sets of 2/);
      const sent = await send(sai, [{ itemId: pens, quantity: 4 }, { itemId: books, quantity: 5 }]);
      const answered = await answerOrder(counter, { orderId: sent.id, turn: sent.turn, lines: [{ lineId: sent.lines[0].id, answer: "only", quantity: 2 }, { lineId: sent.lines[1].id, answer: "none" }] });
      // the shop said "send the rest": fewer goods need no OK
      expect(answered.status).toBe("agreed");
      expect(orderTotal(answered)).toBe(20000);
      await expect(answerOrder(admin, { orderId: sent.id, turn: sent.turn, lines: [] })).rejects.toThrow(/already answered/);
      const input = { shopId: sai, orderId: sent.id, lines: [line(pens, 2, 10000)], paid: [], totalPaise: 20000 };
      const made = await Promise.allSettled([bill(counter, input), bill(counter, input)]);
      expect(made.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      expect((await orderById(sent.id))!.status).toBe("billed");
      expect((await wantedList()).map((row) => row.quantity).sort()).toEqual([2, 5]);
      // a cancelled bill gives the order back to be billed again
      await cancelBill(owner, { billId: (await orderById(sent.id))!.billId!, reason: "Wrong rate" });
      expect(await orderById(sent.id)).toMatchObject({ status: "agreed", billId: undefined });
    });
    it("waits for the shop when something costs more or was added, and only that shop can say OK", async () => {
      const pens = await item();
      const [sai, other] = [await shop(), await shop({ name: "Om Stores", phones: "9820099999" })];
      const sent = await send(sai, [{ itemId: pens, quantity: 1 }]);
      const answered = await answerOrder(owner, { orderId: sent.id, turn: 0, lines: [{ lineId: sent.lines[0].id, answer: "have", ratePaise: 11000 }] });
      expect(answered.status).toBe("answered");
      await expect(bill(owner, { shopId: sai, orderId: sent.id, lines: [line(pens, 1, 11000)], paid: [{ method: "cash", amountPaise: 11000 }], totalPaise: 11000 })).rejects.toThrow(/hasn’t agreed/);
      await expect(agreeOrder({ userId: owner, shopId: other }, { orderId: sent.id, turn: 1 })).rejects.toThrow(/has changed/);
      expect(await orderById(sent.id, other)).toBeNull();
      await agreeOrder({ userId: owner, shopId: sai }, { orderId: sent.id, turn: 1 });
      expect((await orderById(sent.id))!.status).toBe("agreed");
    });
    it("takes an order staff type in, once", async () => {
      const pens = await item();
      const input = { requestId: uuid(), shopId: await shop(), lines: [{ itemId: pens, quantity: 7 }, { name: "Blue chart paper", quantity: 10 }] };
      const both = await Promise.all([addOrder(counter, input), addOrder(counter, input)]);
      expect(both[0].id).toBe(both[1].id);
      expect(both[0]).toMatchObject({ byStaff: true, number: "WO-00001" });
    });
  });

  describe("invitations", () => {
    const person = async (phone: string, more = {}) => String((await User.create({ name: `Person ${phone.slice(-2)}`, phone, phoneVerified: true, roles: ["customer"], ...more }))._id);
    it("a plain link lets in one number, however many open it at once", async () => {
      const invite = await makeInvite(owner, { note: "Pen market" });
      const people = await Promise.all(["9811100001", "9811100002", "9811100003", "9811100004"].map((phone) => person(phone)));
      const tries = await Promise.allSettled(people.map((id, index) => takeInvitation(id, { code: invite.code, shopName: `Shop ${index}` })));
      expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      expect(await WholesaleShop.countDocuments()).toBe(1);
      const used = await inviteByCode(invite.code);
      expect(used).toMatchObject({ state: "used" });
      // the same person opens the link again: straight in, nothing made twice
      await takeInvitation(used!.usedById!, { code: invite.code });
      expect(await WholesaleShop.countDocuments()).toBe(1);
    });
    it("a link for a number lets in only that number, and only once it was checked with a code", async () => {
      const invite = await makeInvite(owner, { phone: "98111 00005" });
      await expect(takeInvitation(await person("9811100006"), { code: invite.code, shopName: "Another" })).rejects.toThrow(/another mobile number/);
      expect((await inviteByCode(invite.code))!.state).toBe("waiting");
      const right = await person("9811100005", { phoneVerified: false });
      await expect(takeInvitation(right, { code: invite.code, shopName: "Right" })).rejects.toThrow(/with a code first/);
      await User.updateOne({ _id: right }, { phoneVerified: true });
      await takeInvitation(right, { code: invite.code, shopName: "Right" });
      expect(await shopOf(right)).toMatchObject({ name: "Right", status: "approved", creditLimitPaise: 0 });
    });
    it("joins the shop staff already keep under that number, with its khata", async () => {
      const sai = await shop({ phones: "9811100007" });
      await addEntry(owner, { shopId: sai, requestId: uuid(), kind: "opening", amountPaise: 50000, days: 10 });
      const invite = await makeInvite(owner, { phone: "9811100007" });
      const id = await person("9811100007");
      await takeInvitation(id, { code: invite.code });
      expect((await shopOf(id))!.id).toBe(sai);
    });
    it("asking without an invitation waits for the owner", async () => {
      const id = await person("9811100008");
      const ask = { name: "Om Stores", ownerName: "Om", address: "Station Road", town: "Roha" };
      await expect(askForShop(id, ask)).rejects.toThrow(/GSTIN, or a photo/);
      await askForShop(id, { ...ask, gstin: "27AAPFU0939F1ZV" });
      const waiting = (await shopOf(id))!;
      expect(waiting.status).toBe("pending");
      await expect(decideShop(admin, { shopId: waiting.id, decision: "approve" })).rejects.toThrow("FORBIDDEN");
      await decideShop(owner, { shopId: waiting.id, decision: "approve" });
      expect((await shopOf(id))!.status).toBe("approved");
    });
  });

  describe("the person's account", () => {
    const buyer = async (phone: string, shopId?: string) => {
      const id = String((await User.create({ name: "Sunil", phone, phoneVerified: true, roles: ["customer"] }))._id);
      if (shopId) await WholesaleShop.updateOne({ _id: shopId }, { $set: { people: [id] } });
      return id;
    };
    it("can't be deleted while the shop owes or waits for goods, and takes nothing else with it", async () => {
      const pens = await item();
      const sai = await shop({}, { limit: 100000 });
      const sunil = await buyer("9811100011", sai);
      await bill(counter, { shopId: sai, lines: [line(pens, 1, 10000)], paid: [], totalPaise: 10000 });
      expect(await deleteBlocker(sunil)).toMatch(/khata isn’t clear/);
      await addEntry(owner, { shopId: sai, requestId: uuid(), kind: "payment", method: "cash", amountPaise: 10000 });
      const order = await addOrder(counter, { requestId: uuid(), shopId: sai, lines: [{ itemId: pens, quantity: 1 }] });
      expect(await deleteBlocker(sunil)).toMatch(/isn’t finished yet/);
      await WholesaleOrder.updateOne({ _id: order.id }, { status: "cancelled" });
      await deleteAccount(sunil);
      // the shop, its bill and its khata stay for the books; the person is gone from it
      expect((await shopById(sai))!.people).toEqual([]);
      expect(await WholesaleBill.countDocuments({ shopId: sai })).toBe(1);
      expect(await WholesaleKhata.countDocuments({ shopId: sai })).toBeGreaterThan(0);
    });
    it("takes a shop that never bought anything with it, and the number on its invitations", async () => {
      const sai = await shop();
      const sunil = await buyer("9811100012", sai);
      await makeInvite(owner, { phone: "9811100019" });
      await WholesaleInvite.updateOne({}, { usedBy: sunil, open: false });
      await deleteAccount(sunil);
      expect(await WholesaleShop.countDocuments()).toBe(0);
      expect((await WholesaleInvite.findOne())!.phone).toBeUndefined();
    });
    it("moves the shop when two accounts become one, unless both buy for a shop", async () => {
      const sai = await shop();
      const google = String((await User.create({ name: "Sunil G", email: "sunil@example.test", roles: ["customer"] }))._id);
      await mongoose.connection.collection("authAccounts").insertOne({ userId: new mongoose.Types.ObjectId(google), providerId: "google", accountId: "g-1" });
      await WholesaleShop.updateOne({ _id: sai }, { $set: { people: [google] } });
      const om = await shop({ name: "Om Stores", phones: "9811100022", town: "Roha" });
      const sunil = await buyer("9811100013", om);
      await expect(absorbGoogleAccount(google, sunil)).rejects.toThrow(/Both accounts buy/);
      await WholesaleShop.updateOne({ _id: om }, { $set: { people: [] } });
      await absorbGoogleAccount(google, sunil);
      expect((await shopById(sai))!.people.map(String)).toEqual([sunil]);
    });
    it("is named in the audit log with the wholesale records it touched", async () => {
      const sai = await shop();
      expect((await auditRecords([sai])).get(sai)).toEqual({ kind: "Wholesale shop", name: "Sai Stationery", href: `/admin/wholesale/shops/${sai}` });
      expect((await auditSearch("sai stat")).targets).toEqual([sai]);
    });
  });

  it("clears test data and nothing else", async () => {
    // Agarwal Online's own records, and a real wholesale bill from a test-free day, must not move
    const pens = await item();
    const real = await bill(owner, { lines: [line(pens, 1, 10000)], paid: [{ method: "cash", amountPaise: 10000 }], totalPaise: 10000 });
    await Order.create({ customerId: owner, number: "AO-1", idempotencyKey: "x", items: [], address: { name: "P", phone: "9000000071", line: "1", pin: "410208" }, paymentMethod: "cod" });
    await mode("testing");
    const [kept, gone] = [await item({ name: "Kept" }), await item({ name: "Gone" })];
    const sai = await shop({}, { limit: 100000 });
    const tested = await bill(counter, { shopId: sai, lines: [line(gone, 1, 10000)], paid: [], totalPaise: 10000 });
    expect(tested).toMatchObject({ number: "TEST/00001", test: true });
    expect(await paperHtml(tested)).toContain("Test · not a bill");
    await addOrder(counter, { requestId: uuid(), shopId: sai, lines: [{ itemId: gone, quantity: 1 }] });
    await keepItems(owner, [kept]);
    const total = () => testCounts().then((counts) => Object.values(counts).reduce((sum, count) => sum + count, 0));
    await expect(clearTestData(owner, { word: "yes", total: await total() })).rejects.toThrow(/Type CLEAR/);
    await expect(clearTestData(owner, { word: "CLEAR", total: 1 })).rejects.toThrow(/has changed/);
    await expect(clearTestData(admin, { word: "CLEAR", total: await total() })).rejects.toThrow("FORBIDDEN");
    await clearTestData(owner, { word: "clear", total: await total() });
    expect(await total()).toBe(0);
    expect((await itemList()).map((row) => row.name).sort()).toEqual(["Kept", "Reynolds pens"]);
    expect(await WholesaleBill.find().distinct("number")).toEqual([real.number]);
    expect((await khataOf(sai)).state.owedPaise).toBe(0);
    expect(await Order.countDocuments()).toBe(1);
    expect(await User.countDocuments()).toBe(3);
    expect(await WholesaleShop.countDocuments()).toBe(1);
    expect(await AuditLog.countDocuments({ action: "wholesale.test.clear" })).toBe(1);
  });
});
