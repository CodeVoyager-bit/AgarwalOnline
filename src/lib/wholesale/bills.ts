import type mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "../db/connect";
import { phoneSchema } from "../auth/otp";
import { financialYear } from "../commerce/bill-split";
import { istDate } from "../commerce/delivery";
import { Sequence } from "../commerce/models";
import { formatPrice } from "../display";
import { newToken } from "../lists/service";
import { shopSettings } from "../settings/shop";
import { gstinField, gstRateField, hsnField, optionalField, SHOP_STATE } from "../tax/gst";
import { taxProfile } from "../tax/profile";
import { dueDate, udhaarProblem } from "./khata";
import { CASH_WORDS, cashToday, holdShop, khataOf } from "./khata-service";
import { WholesaleBill, WholesaleItem, WholesaleKhata, WholesaleOrder, WholesaleShop, WholesaleShopRate } from "./models";
import { MAX_QUANTITY, rateFor, staffFloor, type Slab } from "./rates";
import { isId, note, oid, Plain, recordId, together, worker, type Worker } from "./staff";
import { isTest } from "./switches";
import { billSum, limitProblem, lineAmount, paidSum, type Paid } from "./totals";
import { CASH_CEILING_PAISE, NAMED_BUYER_PAISE, PAY_WAY_VALUES, UNIT_VALUES, type PayWay, type Unit } from "./words";

export type BillLine = {
  id: string;
  itemId?: string;
  name: string;
  nameMr?: string;
  unit: Unit;
  unitNote?: string;
  quantity: number;
  ratePaise: number;
  mrpPaise?: number;
  hsnCode?: string;
  gstRatePercent: number;
  tallyName?: string;
  normalPaise?: number;
  usualPaise?: number;
  typed: boolean;
  /** On a return: the line of the bill it takes back. */
  lineId?: string;
};
export type Bill = {
  id: string;
  kind: "bill" | "return";
  number: string;
  shopId?: string;
  buyer: { name?: string; phone?: string; address?: string; gstin?: string };
  seller: { legalName: string; address?: string; phone?: string; email?: string; gstin?: string; stateCode?: string };
  lines: BillLine[];
  subtotalPaise: number;
  lessPaise: number;
  roundPaise: number;
  totalPaise: number;
  paid: Paid[];
  udhaarPaise: number;
  dueAt?: Date;
  beforePaise?: number;
  sent: boolean;
  note?: string;
  orderId?: string;
  returnOf?: string;
  returnOfNumber?: string;
  byId: string;
  byName?: string;
  wrong?: { reason: string; at: Date };
  cancelled?: { reason: string; at: Date };
  shareToken?: string;
  test: boolean;
  createdAt: Date;
};
type LineDoc = Omit<BillLine, "id" | "itemId" | "lineId" | "typed"> & { _id: unknown; itemId?: unknown; lineId?: unknown; typed?: boolean };
type BillDoc = Omit<Bill, "id" | "shopId" | "orderId" | "returnOf" | "byId" | "lines" | "test" | "sent"> & {
  _id: unknown;
  shopId?: unknown;
  orderId?: unknown;
  returnOf?: unknown;
  by: unknown;
  lines: LineDoc[];
  test?: boolean;
  sent?: boolean;
};
export const toBill = ({ _id, shopId, orderId, returnOf, by, lines, test, sent, ...doc }: BillDoc): Bill => ({
  ...doc,
  id: String(_id),
  buyer: doc.buyer ?? {},
  shopId: shopId ? String(shopId) : undefined,
  orderId: orderId ? String(orderId) : undefined,
  returnOf: returnOf ? String(returnOf) : undefined,
  byId: String(by),
  lines: lines.map(({ _id: lineKey, itemId, lineId, typed, ...line }) => ({ ...line, id: String(lineKey), itemId: itemId ? String(itemId) : undefined, lineId: lineId ? String(lineId) : undefined, typed: Boolean(typed) })),
  paid: (doc.paid ?? []).map(({ method, amountPaise }) => ({ method, amountPaise })),
  test: Boolean(test),
  sent: Boolean(sent),
  wrong: doc.wrong?.at ? doc.wrong : undefined,
  cancelled: doc.cancelled?.at ? doc.cancelled : undefined,
});

const paise = z.number().int().min(0).max(100_000_000_00);
const text = (max: number) => optionalField(z.string().trim().max(max));
const lineInput = z.object({
  /** Missing for an item typed in by hand. */
  itemId: recordId.optional(),
  name: z.string().trim().min(1, "Write the item’s name.").max(120),
  unit: z.enum(UNIT_VALUES).default("piece"),
  quantity: z.number({ error: "Quantity: enter a whole number." }).int("Quantity: enter a whole number.").min(1, "Quantity: at least 1.").max(MAX_QUANTITY, `Quantity: at most ${MAX_QUANTITY}.`),
  ratePaise: z.number({ error: "Rate: enter an amount in rupees." }).int().min(1, "Rate: enter an amount in rupees.").max(100_000_000),
  /** For a typed item, or a list item that has no GST rate yet. */
  gstRatePercent: optionalField(gstRateField),
  hsnCode: optionalField(hsnField),
  /** "Keep this rate for this shop". */
  keep: z.boolean().optional(),
});
const paidInput = z
  .array(z.object({ method: z.enum(PAY_WAY_VALUES), amountPaise: paise }))
  .max(3)
  .transform((parts) => parts.filter((part) => part.amountPaise > 0));
export const billInput = z.object({
  requestId: z.uuid(),
  shopId: recordId.optional(),
  /** Who a walk-in is, when they say. */
  buyer: z.object({ name: text(80), phone: optionalField(phoneSchema), address: text(300), gstin: optionalField(gstinField) }).default({}),
  lines: z.array(lineInput).min(1, "Add at least one item.").max(300, "At most 300 lines on one bill."),
  lessPaise: paise.default(0),
  paid: paidInput.default([]),
  sent: z.boolean().default(false),
  note: text(200),
  orderId: recordId.optional(),
  /** How often the page had to send it before it got through: the count that says whether billing without internet is worth building. */
  waited: z.number().int().min(0).max(100_000).optional(),
  /** The total the screen showed. The server works it out again, and a difference stops the save. */
  totalPaise: paise,
});
export type BillInput = z.input<typeof billInput>;

/** The next number of a series. Taken inside the save, so a save that fails leaves no gap. */
export async function nextNumber(series: string, session: mongoose.ClientSession) {
  const count = await Sequence.findOneAndUpdate({ key: `wholesale:${series}` }, { $inc: { value: 1 } }, { upsert: true, returnDocument: "after", session });
  return `${series}/${String(count.value).padStart(5, "0")}`;
}
const seriesOf = (kind: "bill" | "return", test: boolean, prefix: string, at: Date) =>
  test ? (kind === "bill" ? "TEST" : "TEST-R") : `${prefix}${kind === "bill" ? "" : "R"}/${financialYear(at)}`;

/** The shop's details as they are now, kept on the paper. A buyer from another state waits for the CA's answer. */
async function sellerFor(buyerGstin?: string) {
  const profile = await taxProfile(true);
  const state = profile.stateCode ?? SHOP_STATE;
  if (buyerGstin && !buyerGstin.startsWith(state))
    throw new Plain("This GSTIN is from another state. Such a bill needs IGST, which isn’t set up yet: ask your CA first, and make this one the way you do today.");
  return { legalName: profile.legalName, address: profile.address, phone: profile.phone, email: profile.email, gstin: profile.gstin, stateCode: state };
}

type ItemRow = {
  _id: unknown; name: string; nameMr?: string; unit: Unit; unitNote?: string; mrpPaise?: number; step: number; slabs: Slab[];
  gstRatePercent?: number; hsnCode?: string; tallyName?: string; lowestPaise?: number;
};
/**
 * The lines as they go on the bill: facts from the item as it is now, the rate as staff gave it. A rate is never
 * above the MRP, and staff can't go under their limit, on a line or with "Less ₹" on the whole bill; an owner can.
 */
async function pricedLines(actor: Worker, data: z.output<typeof billInput>, shop: { _id: unknown; discountPercent?: number } | null, session: mongoose.ClientSession) {
  const ids = data.lines.flatMap((line) => (line.itemId ? [line.itemId] : []));
  const items = new Map((await WholesaleItem.find({ _id: { $in: ids } }).session(session).lean<ItemRow[]>()).map((item) => [String(item._id), item]));
  const own = new Map(
    shop ? (await WholesaleShopRate.find({ shopId: shop._id, itemId: { $in: ids } }).session(session).lean<{ itemId: unknown; ratePaise: number }[]>()).map((rate) => [String(rate.itemId), rate.ratePaise]) : [],
  );
  const { limitPercent } = await shopSettings("wholesale", true);
  const lines = data.lines.map((line) => {
    const item = line.itemId ? items.get(line.itemId) : undefined;
    if (line.itemId && !item) throw new Plain(`${line.name} isn’t in the wholesale list any more. Take it off, or type it in by hand.`);
    const gstRatePercent = item?.gstRatePercent ?? line.gstRatePercent;
    if (gstRatePercent == null) throw new Plain(`${line.name}: choose its GST rate first.`);
    if (!item) return { name: line.name, unit: line.unit, quantity: line.quantity, ratePaise: line.ratePaise, gstRatePercent, hsnCode: line.hsnCode, typed: true, floorPaise: null };
    if (item.mrpPaise && line.ratePaise > item.mrpPaise) throw new Plain(`${item.name}: ${formatPrice(line.ratePaise)} is above the MRP ${formatPrice(item.mrpPaise)}.`);
    const usual = rateFor(item, line.quantity, { ownPaise: own.get(line.itemId!), discountPercent: shop?.discountPercent });
    return {
      itemId: item._id,
      name: item.name,
      nameMr: item.nameMr,
      unit: item.unit,
      unitNote: item.unitNote,
      quantity: line.quantity,
      ratePaise: line.ratePaise,
      mrpPaise: item.mrpPaise,
      hsnCode: item.hsnCode ?? line.hsnCode,
      gstRatePercent,
      tallyName: item.tallyName,
      normalPaise: usual.normalPaise ?? undefined,
      usualPaise: usual.ratePaise ?? undefined,
      typed: undefined,
      floorPaise: staffFloor(usual, limitPercent, item.lowestPaise),
    };
  });
  if (!actor.owner) {
    const problem = limitProblem(lines, data.lessPaise);
    if (problem) throw new Plain(problem);
  }
  return lines.map((line) => ({ ...line, floorPaise: undefined }));
}

/**
 * Saves a bill: the number, what the shop owes, the money taken and the order it came from, all or nothing.
 * Sending the same `requestId` again gives back the bill that was made the first time.
 */
export async function makeBill(actorId: string, input: unknown): Promise<Bill> {
  const data = billInput.parse(input);
  const actor = await worker(actorId, "wholesale:bill");
  return together(async (session) => {
    const already = await WholesaleBill.findOne({ requestId: data.requestId }).session(session).lean<BillDoc>();
    if (already) {
      const bill = toBill(already);
      // the first try got through after all, and the bill was changed on the page since
      const same = bill.totalPaise === data.totalPaise && bill.shopId === data.shopId && bill.lines.length === data.lines.length && bill.lines.every((line, index) => line.quantity === data.lines[index].quantity && line.ratePaise === data.lines[index].ratePaise);
      if (!same) throw new Plain(`This bill was already saved as ${bill.number}, before the last changes. Open it under Bills; if it isn’t right, press “Wrong bill” there.`);
      return bill;
    }
    const shop = data.shopId ? await holdShop(data.shopId, session) : null;
    if (data.shopId && !shop) throw new Plain("That shop isn’t in the list any more.");
    const lines = await pricedLines(actor, data, shop, session);
    const sums = billSum(lines, data.lessPaise);
    if (sums.totalPaise < 100) throw new Plain("This bill comes to nothing. Check the quantities and what was taken off.");
    if (sums.totalPaise !== data.totalPaise) throw new Plain(`The total here is ${formatPrice(sums.totalPaise)}, not ${formatPrice(data.totalPaise)}. Check the lines and save again.`);
    const now = new Date();
    const buyer = shop
      ? { name: shop.name, phone: shop.phones?.[0], address: [shop.address, shop.town, shop.pin].filter(Boolean).join(", ") || undefined, gstin: shop.gstin ?? undefined }
      : data.buyer;
    if (sums.totalPaise >= NAMED_BUYER_PAISE && !buyer.gstin && (!buyer.name || !buyer.address))
      throw new Plain("A bill of ₹50,000 or more to a buyer without a GSTIN needs their name and address.");
    const paidPaise = paidSum(data.paid);
    const udhaarPaise = sums.totalPaise - paidPaise;
    if (udhaarPaise < 0) throw new Plain("More was paid than the bill comes to. Put the bill’s own amount here; extra money goes in as a payment on the shop’s khata.");
    if (udhaarPaise && !shop) throw new Plain("Someone who isn’t in the shop list pays in full. For udhaar, pick the shop first.");
    const cash = data.paid.reduce((sum, part) => sum + (part.method === "cash" ? part.amountPaise : 0), 0);
    if (cash && cash + (shop ? await cashToday(shop._id, session, now) : 0) >= CASH_CEILING_PAISE) throw new Plain(CASH_WORDS);
    const test = isTest(actor.mode, shop);
    let beforePaise: number | undefined;
    if (shop) {
      const { state } = await khataOf(shop._id, session);
      beforePaise = state.owedPaise;
      if (udhaarPaise) {
        if (shop.status !== "approved") throw new Plain(`${shop.name} is ${shop.status === "paused" ? "paused" : "not approved yet"}, so no udhaar. It can pay in full.`);
        const problem = udhaarProblem(shop, state, udhaarPaise);
        if (problem) throw new Plain(problem);
        // the owner's yes was for one bill
        if (shop.allowNext) await WholesaleShop.updateOne({ _id: shop._id }, { $unset: { allowNext: "" } }, { session });
      }
    }
    if (data.orderId) await billOrder(data.orderId, shop?._id, session);
    const seller = await sellerFor(buyer.gstin ?? undefined);
    const { prefix } = await shopSettings("wholesale", true);
    const [bill] = await WholesaleBill.create(
      [
        {
          kind: "bill",
          number: await nextNumber(seriesOf("bill", test, String(prefix), now), session),
          requestId: data.requestId,
          shopId: shop?._id,
          buyer,
          seller,
          lines,
          ...sums,
          paid: data.paid,
          udhaarPaise,
          dueAt: udhaarPaise ? dueDate(now, shop!.creditDays) : undefined,
          beforePaise,
          sent: data.sent || undefined,
          note: data.note,
          waited: data.waited || undefined,
          orderId: data.orderId,
          by: oid(actor.id),
          byName: actor.name,
          test: test || undefined,
        },
      ],
      { session },
    );
    if (data.orderId) await WholesaleOrder.updateOne({ _id: data.orderId }, { $set: { billId: bill._id } }, { session });
    if (shop) {
      const entry = { shopId: shop._id, at: now, billId: bill._id, by: oid(actor.id), byName: actor.name, test: test || undefined };
      await WholesaleKhata.create(
        [
          { ...entry, kind: "bill", amountPaise: sums.totalPaise, dueAt: udhaarPaise ? dueDate(now, shop.creditDays) : undefined },
          ...(paidPaise ? [{ ...entry, kind: "payment", amountPaise: -paidPaise, clearsId: bill._id, method: data.paid.length === 1 ? data.paid[0].method : undefined }] : []),
        ],
        { session, ordered: true },
      );
      for (const [index, line] of data.lines.entries()) if (line.keep && line.itemId) await keepRate(shop._id, line.itemId, lines[index].ratePaise, actor, test, session);
    }
    return toBill(bill.toObject());
  });
}
/** An agreed order becomes this bill, once. */
async function billOrder(orderId: string, shopId: unknown, session: mongoose.ClientSession) {
  const order = await WholesaleOrder.findOneAndUpdate({ _id: orderId, shopId, status: "agreed" }, { $set: { status: "billed" }, $inc: { turn: 1 } }, { session });
  if (!order) throw new Plain("This order has already been billed, or the shop hasn’t agreed to it yet. Open the order to see.");
}
/** "Keep this rate for this shop". A practice bill never replaces a rate the owner really saved. */
async function keepRate(shopId: unknown, itemId: string, ratePaise: number, actor: Worker, test: boolean, session: mongoose.ClientSession) {
  if (test && (await WholesaleShopRate.exists({ shopId, itemId, test: { $ne: true } }).session(session))) return;
  await WholesaleShopRate.updateOne(
    { shopId, itemId },
    { $set: { ratePaise, setBy: oid(actor.id), ...(test ? { test: true } : {}) }, ...(test ? {} : { $unset: { test: "" } }) },
    { upsert: true, session },
  );
  await note(actor.id, "rate.keep", shopId, { item: itemId, rate: formatPrice(ratePaise) }, session);
}

/** How many of each line of a bill can still come back. */
export async function leftToReturn(bill: Pick<Bill, "id" | "lines">, session?: mongoose.ClientSession) {
  const returns = await WholesaleBill.find({ returnOf: bill.id, cancelled: { $exists: false } }).select("lines").session(session ?? null).lean<BillDoc[]>();
  const back = new Map<string, number>();
  for (const line of returns.flatMap((paper) => paper.lines)) back.set(String(line.lineId), (back.get(String(line.lineId)) ?? 0) + line.quantity);
  return Object.fromEntries(bill.lines.map((line) => [line.id, line.quantity - (back.get(line.id) ?? 0)]));
}
const returnInput = z.object({
  requestId: z.uuid(),
  billId: recordId,
  lines: z.array(z.object({ lineId: recordId, quantity: z.number({ error: "Enter how many came back." }).int().min(0).max(MAX_QUANTITY) })).max(300),
  /** Off the shop's khata, or money handed back. */
  back: z.enum(["khata", ...PAY_WAY_VALUES], { error: "Choose how it is given back." }),
  note: text(200),
});
/**
 * Goods that came back: a paper of its own against the bill, at the rate that was billed, less their share of
 * anything taken off the whole bill. It lowers the khata, or money is handed back.
 */
export async function makeReturn(actorId: string, input: unknown): Promise<Bill> {
  const data = returnInput.parse(input);
  const actor = await worker(actorId, "wholesale:bill");
  return together(async (session) => {
    const already = await WholesaleBill.findOne({ requestId: data.requestId }).session(session).lean<BillDoc>();
    if (already) return toBill(already);
    // held, so two returns at once can't both take back the same goods
    const doc = await WholesaleBill.findOneAndUpdate({ _id: data.billId, kind: "bill", cancelled: { $exists: false } }, { $inc: { returns: 1 } }, { session, returnDocument: "after" }).lean<BillDoc>();
    if (!doc) throw new Plain("That bill can’t take a return. Open it again to see why.");
    const bill = toBill(doc);
    const left = await leftToReturn(bill, session);
    const wanted = new Map(data.lines.filter((line) => line.quantity > 0).map((line) => [line.lineId, line.quantity]));
    const lines = bill.lines.flatMap((line) => {
      const quantity = wanted.get(line.id);
      if (!quantity) return [];
      if (quantity > left[line.id]) throw new Plain(`${line.name}: only ${left[line.id]} of these can still come back on this bill.`);
      const { id, ...facts } = line;
      return [{ ...facts, quantity, lineId: id }];
    });
    if (!lines.length) throw new Plain("Enter how many of an item came back.");
    const subtotal = lines.reduce((sum, line) => sum + lineAmount(line), 0);
    const sums = billSum(lines, Math.round((bill.lessPaise * subtotal) / bill.subtotalPaise));
    if (sums.totalPaise < 100) throw new Plain("These come to nothing.");
    if (data.back === "khata" && !bill.shopId) throw new Plain("This buyer has no khata. Give the money back.");
    const shop = bill.shopId ? await holdShop(bill.shopId, session) : null;
    const now = new Date();
    const { prefix } = await shopSettings("wholesale", true);
    const [paper] = await WholesaleBill.create(
      [
        {
          kind: "return",
          number: await nextNumber(seriesOf("return", bill.test, String(prefix), now), session),
          requestId: data.requestId,
          shopId: bill.shopId,
          buyer: bill.buyer,
          // the paper it goes against had these details, whatever they are today
          seller: bill.seller,
          lines,
          ...sums,
          paid: data.back === "khata" ? [] : [{ method: data.back, amountPaise: sums.totalPaise }],
          udhaarPaise: data.back === "khata" ? sums.totalPaise : 0,
          beforePaise: shop ? (await khataOf(shop._id, session)).state.owedPaise : undefined,
          note: data.note,
          returnOf: bill.id,
          returnOfNumber: bill.number,
          by: oid(actor.id),
          byName: actor.name,
          test: bill.test || undefined,
        },
      ],
      { session },
    );
    if (shop && data.back === "khata")
      await WholesaleKhata.create([{ shopId: shop._id, kind: "return", amountPaise: -sums.totalPaise, at: now, billId: paper._id, clearsId: bill.id, by: oid(actor.id), byName: actor.name, test: bill.test || undefined }], { session });
    await note(actor.id, "return", paper._id, { number: paper.number, bill: bill.number, amount: formatPrice(sums.totalPaise), back: data.back }, session);
    return toBill(paper.toObject());
  });
}

const reasonInput = z.object({ billId: recordId, reason: z.string().trim().min(3, "Write what is wrong, like “Wrong shop”.").max(200) });
/** Staff can't cancel: they say a bill is wrong and why, and it waits for an owner. */
export async function markWrong(actorId: string, input: unknown) {
  const data = reasonInput.parse(input);
  const actor = await worker(actorId, "wholesale:bill");
  const bill = await WholesaleBill.findOneAndUpdate(
    { _id: data.billId, cancelled: { $exists: false }, wrong: { $exists: false } },
    { $set: { wrong: { reason: data.reason, by: oid(actor.id), at: new Date() } } },
  );
  if (!bill) throw new Plain("This bill is already marked or cancelled.");
  await note(actor.id, "bill.wrong", data.billId, { number: bill.number, reason: data.reason });
  return { number: bill.number as string };
}
/** The owner cancels a bill or a return, or says a marked bill was right after all. The number stays in the list and is never used again. */
export async function cancelBill(actorId: string, input: unknown) {
  const data = reasonInput.parse(input);
  const actor = await worker(actorId, "settings:write");
  return together(async (session) => {
    const doc = await WholesaleBill.findOneAndUpdate(
      { _id: data.billId, cancelled: { $exists: false } },
      { $set: { cancelled: { reason: data.reason, by: oid(actor.id), at: new Date() } }, $inc: { returns: 1 } },
      { session, returnDocument: "after" },
    ).lean<BillDoc>();
    if (!doc) throw new Plain("This one is already cancelled.");
    const bill = toBill(doc);
    if (bill.kind === "bill" && (await WholesaleBill.exists({ returnOf: bill.id, cancelled: { $exists: false } }).session(session)))
      throw new Plain("Goods from this bill came back on a return. Cancel the return first.");
    const shop = bill.shopId ? await holdShop(bill.shopId, session) : null;
    // the money taken with the bill goes with it, so only the udhaar part is left to take off
    if (shop && bill.udhaarPaise)
      await WholesaleKhata.create(
        [
          {
            shopId: shop._id,
            kind: "cancel",
            amountPaise: bill.kind === "bill" ? -bill.udhaarPaise : bill.udhaarPaise,
            billId: bill.id,
            ...(bill.kind === "bill" ? { clearsId: bill.id } : { dueAt: dueDate(new Date(), shop.creditDays) }),
            note: data.reason,
            by: oid(actor.id),
            byName: actor.name,
            test: bill.test || undefined,
          },
        ],
        { session },
      );
    // the order it was made from can be billed again
    if (bill.orderId) await WholesaleOrder.updateOne({ _id: bill.orderId, billId: bill.id }, { $set: { status: "agreed" }, $unset: { billId: "" }, $inc: { turn: 1 } }, { session });
    await note(actor.id, "bill.cancel", bill.id, { number: bill.number, amount: formatPrice(bill.totalPaise), reason: data.reason }, session);
    return { number: bill.number };
  });
}
export async function clearWrong(actorId: string, billId: string) {
  const actor = await worker(actorId, "settings:write");
  const bill = await WholesaleBill.findOneAndUpdate({ _id: recordId.parse(billId), cancelled: { $exists: false } }, { $unset: { wrong: "" } });
  if (bill) await note(actor.id, "bill.right", billId, { number: bill.number });
}

export async function billById(id: string) {
  await connectDB();
  const doc = isId(id) ? await WholesaleBill.findById(id).lean<BillDoc>() : null;
  return doc ? toBill(doc) : null;
}
export async function billByLink(code: string) {
  await connectDB();
  const doc = /^[A-Za-z0-9_-]{24}$/.test(code) ? await WholesaleBill.findOne({ shareToken: code }).lean<BillDoc>() : null;
  return doc ? toBill(doc) : null;
}
export const returnsOf = async (billId: string) => (await WholesaleBill.find({ returnOf: billId }).sort({ createdAt: 1 }).lean<BillDoc[]>()).map(toBill);
export async function billsOfShop(shopId: string, limit = 100) {
  await connectDB();
  return (await WholesaleBill.find({ shopId }).sort({ createdAt: -1 }).limit(limit).lean<BillDoc[]>()).map(toBill);
}
/** The bill's own link for WhatsApp, made the first time it is asked for. `reset` turns the old one off. */
export async function billLinkCode(billId: string, reset = false) {
  await connectDB();
  if (!reset) {
    const bill = await WholesaleBill.findById(billId).select("shareToken").lean<{ shareToken?: string }>();
    if (bill?.shareToken) return bill.shareToken;
  }
  const code = newToken();
  await WholesaleBill.updateOne({ _id: billId, ...(reset ? {} : { shareToken: { $exists: false } }) }, { $set: { shareToken: code } });
  return (await WholesaleBill.findById(billId).select("shareToken").lean<{ shareToken: string }>())!.shareToken;
}

/** The last rate this shop paid for each item, and when: what staff see beside the rate box. */
export async function lastRates(shopId: string): Promise<Record<string, { ratePaise: number; at: string }>> {
  const bills = await WholesaleBill.find({ shopId, kind: "bill", cancelled: { $exists: false } }).sort({ createdAt: -1 }).limit(60).select("lines.itemId lines.ratePaise createdAt").lean<BillDoc[]>();
  const last: Record<string, { ratePaise: number; at: string }> = {};
  for (const bill of bills) for (const line of bill.lines) if (line.itemId) last[String(line.itemId)] ??= { ratePaise: line.ratePaise, at: bill.createdAt.toISOString() };
  return last;
}

const dayStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
const nextDay = (day: string) => new Date(dayStart(day).getTime() + 86_400_000);
export type BillFilter = { from: string; to: string; q?: string; show?: "wrong" | "returns" | "cancelled" | "udhaar" };
/** Bills and returns between two days in India, newest first. */
export async function billList({ from, to, q, show }: BillFilter) {
  await connectDB();
  const docs = await WholesaleBill.find({
    createdAt: { $gte: dayStart(from), $lt: nextDay(to) },
    ...(show === "wrong" ? { wrong: { $exists: true }, cancelled: { $exists: false } } : {}),
    ...(show === "returns" ? { kind: "return" } : {}),
    ...(show === "cancelled" ? { cancelled: { $exists: true } } : {}),
    ...(show === "udhaar" ? { kind: "bill", udhaarPaise: { $gt: 0 } } : {}),
  })
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean<BillDoc[]>();
  const words = q?.trim().toLowerCase();
  return docs.map(toBill).filter((bill) => !words || [bill.number, bill.buyer.name, bill.buyer.phone, bill.byName].some((value) => value?.toLowerCase().includes(words)));
}
export const waitingForCancel = async () => {
  await connectDB();
  return (await WholesaleBill.find({ wrong: { $exists: true }, cancelled: { $exists: false } }).sort({ createdAt: 1 }).lean<BillDoc[]>()).map(toBill);
};

/**
 * What came in between two days: money taken with bills from the bills, money paid later from the khata, never both.
 * Cancelled bills count for nothing; a bill marked wrong still counts until an owner cancels it, and is shown apart.
 */
export async function dayTotal(from: string, to = from) {
  await connectDB();
  const when = { $gte: dayStart(from), $lt: nextDay(to) };
  const [bills, payments] = await Promise.all([
    WholesaleBill.find({ createdAt: when, cancelled: { $exists: false } }).select("kind totalPaise paid udhaarPaise by byName wrong").lean<BillDoc[]>(),
    WholesaleKhata.find({ at: when, kind: "payment", billId: { $exists: false } }).select("amountPaise method byName").lean<{ amountPaise: number; method: PayWay; byName?: string }[]>(),
  ]);
  const ways = Object.fromEntries(PAY_WAY_VALUES.map((way) => [way, 0])) as Record<PayWay, number>;
  const people = new Map<string, { name: string; bills: number; salesPaise: number; takenPaise: number }>();
  const person = (name = "Staff") => people.get(name) ?? people.set(name, { name, bills: 0, salesPaise: 0, takenPaise: 0 }).get(name)!;
  let [salesPaise, returnsPaise, udhaarPaise, wrongPaise, laterPaise] = [0, 0, 0, 0, 0];
  for (const bill of bills) {
    const sign = bill.kind === "bill" ? 1 : -1;
    for (const part of bill.paid) ways[part.method] += sign * part.amountPaise;
    const who = person(bill.byName);
    who.takenPaise += sign * paidSum(bill.paid);
    if (bill.kind === "bill") {
      who.bills += 1;
      who.salesPaise += bill.totalPaise;
      salesPaise += bill.totalPaise;
      udhaarPaise += bill.udhaarPaise;
    } else returnsPaise += bill.totalPaise;
    if (bill.wrong?.at) wrongPaise += bill.totalPaise;
  }
  for (const payment of payments) {
    ways[payment.method] += -payment.amountPaise;
    laterPaise += -payment.amountPaise;
    person(payment.byName).takenPaise += -payment.amountPaise;
  }
  return {
    bills: bills.filter((bill) => bill.kind === "bill").length,
    salesPaise,
    returnsPaise,
    udhaarPaise,
    wrongPaise,
    /** Money paid on khatas, apart from what came with a bill. */
    laterPaise,
    ways,
    takenPaise: Object.values(ways).reduce((sum, value) => sum + value, 0),
    people: [...people.values()].sort((a, b) => b.salesPaise - a.salesPaise),
  };
}
export const today = () => istDate(new Date());
/** How many bills since the first of the month had to wait for the internet at the counter. */
export async function billsThatWaited() {
  await connectDB();
  return WholesaleBill.countDocuments({ waited: { $gt: 0 }, createdAt: { $gte: dayStart(`${today().slice(0, 7)}-01`) } });
}
