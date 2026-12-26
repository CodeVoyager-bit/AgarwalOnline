import { billNumber } from "../commerce/bill";
import { AGARWAL, orderBillList } from "../commerce/bill-split";
import { istDate } from "../commerce/delivery";
import { Order } from "../commerce/models";
import { AuditLog, Product, ProductVariant } from "../db/models";
import { notDeleted } from "../catalog/deleted";
import { lineFacts } from "../documents/line-facts";
import { CODCollection } from "../operations/models";
import { Refund } from "../payments/models";
import { SHOP_STATE, stateName } from "../tax/gst";
import { taxProfile } from "../tax/profile";
import { tallyOwner, tallySettings, type TallySettings } from "./settings";
import { tallyXml, toVoucher, type Outcome, type TallyOrder, type Voucher } from "./voucher";

const FIELDS = "number items address.name bill promotionDiscountPaise deliveryPaise totalPaise paymentMethod tally";
type StoredOrder = TallyOrder & { tally?: { fileAt?: Date; number?: string; totalPaise?: number } };

/** Midnight in India at the start of a day like "2026-12-27". */
const startOf = (day: string) => new Date(`${day}T00:00:00+05:30`);
/** Bills given from the start date on that haven't gone in a file yet. */
const unsent = (settings: TallySettings) => ({
  deliveryStatus: "delivered",
  "bill.issuedAt": { $gte: startOf(settings.startDate) },
  "tally.fileAt": { $exists: false },
});

/** Works out what becomes of each order's bill, oldest bill first. */
async function outcomes(orders: StoredOrder[], settings: TallySettings) {
  const items = orders.flatMap((order) => order.items);
  const [facts, packs, collections] = await Promise.all([
    lineFacts(items),
    ProductVariant.find({ _id: { $in: items.map((item) => item.variantId) } })
      .select("tallyName")
      .lean<{ _id: unknown; tallyName?: string }[]>(),
    CODCollection.find({ orderId: { $in: orders.map((order) => order._id) } })
      .select("orderId method")
      .lean<{ orderId: unknown; method?: "cash" | "upi" }[]>(),
  ]);
  const names = new Map(packs.map((pack) => [String(pack._id), pack.tallyName]));
  const paidBy = new Map(collections.map((collection) => [String(collection.orderId), collection.method]));
  return orders.map((order) => ({ order, outcome: toVoucher(order, settings, names, facts, paidBy.get(String(order._id))) }));
}
const readyOf = (results: { outcome: Outcome }[]) => results.flatMap(({ outcome }) => (outcome.kind === "ready" ? [outcome.voucher] : []));
/** What Agarwal's own bill on an order comes to, without items a provider billed. */
const ownTotal = (order: StoredOrder) => orderBillList(order).find((bill) => bill.key === AGARWAL)?.totalPaise ?? 0;
const byBillDate = { "bill.issuedAt": 1, _id: 1 } as const;

/**
 * Puts every bill that is ready in a new file. Each is stamped with the file's time, so it goes in one file
 * only, and one that is still waiting goes in the next file instead of being skipped.
 */
export async function makeTallyFile(actorId: string) {
  await tallyOwner(actorId);
  const settings = await tallySettings();
  if (!settings) throw Error("Fill in the Tally ledger names first.");
  const orders = await Order.find(unsent(settings)).sort(byBillDate).select(FIELDS).lean<StoredOrder[]>();
  const vouchers = readyOf(await outcomes(orders, settings));
  if (!vouchers.length) throw Error("No bills are ready for a file.");
  const fileAt = new Date();
  // the filter again: a bill someone else's tap put in a file a moment ago stays in that one
  const { modifiedCount } = await Order.bulkWrite(
    vouchers.map((voucher) => ({
      updateOne: {
        filter: { _id: voucher.orderId, "tally.fileAt": { $exists: false } },
        update: { $set: { tally: { fileAt, number: voucher.number, totalPaise: voucher.totalPaise } } },
        timestamps: false,
      },
    })),
  );
  if (!modifiedCount) throw Error("Those bills have just gone in another file.");
  await AuditLog.create({ actorId, action: "tally.file", target: fileAt.toISOString(), details: { bills: modifiedCount } });
  return { fileAt, bills: modifiedCount };
}

/**
 * A file made before, drawn again from its bills: nothing changes, so it can be downloaded as often as
 * needed, and a Tally name or ledger corrected since is used. A file is never handed over with a bill missing.
 */
export async function tallyFile(actorId: string, fileAt: Date) {
  await tallyOwner(actorId);
  const settings = await tallySettings();
  const orders = await Order.find({ "tally.fileAt": fileAt }).sort(byBillDate).select(FIELDS).lean<StoredOrder[]>();
  if (!settings || !orders.length) return null;
  const results = await outcomes(orders, settings);
  const vouchers = readyOf(results);
  if (vouchers.length < orders.length) {
    const { order, outcome } = results.find((result) => result.outcome.kind !== "ready")!;
    const why =
      outcome.kind === "waiting"
        ? `${outcome.missing.map((item) => ("pack" in item ? `${item.name} has no name in Tally` : `no ledger is set for ${item.ledger}`)).join("; ")}`
        : outcome.kind === "by-hand"
          ? outcome.reason
          : "it has no items of ours";
    throw Error(`This file can’t be made again yet. Bill ${billNumber(order as { number: string })}: ${why}.`);
  }
  const state = stateName((await taxProfile(true)).stateCode) ?? stateName(SHOP_STATE)!;
  return { xml: tallyXml(vouchers, state), name: `tally-${istDate(fileAt)}-${vouchers.length}-bills.xml` };
}

/** One row to type into Tally by hand, for a month: a bill or refund the file can't carry. */
export type ByHand = { key: string; orderId: string; bill: string; at: Date; paise: number; what: string };
/** A pack or ledger that bills are waiting for, and how many bills. */
export type Waiting = { key: string; name: string; productId?: string; packId?: string; bills: number };

/** Everything the Tally page shows, with the month whose by-hand entries are wanted ("2026-12"). */
export async function tallyOverview(month: string) {
  const settings = await tallySettings();
  const [unnamed, unrated] = await Promise.all([
    ProductVariant.countDocuments({ ...notDeleted, active: { $ne: false }, tallyName: { $in: [null, ""] } }),
    Product.countDocuments({ ...notDeleted, status: "published", gstRatePercent: null }),
  ]);
  if (!settings) return { settings, unnamed, unrated, ready: [] as Voucher[], held: 0, waiting: [] as Waiting[], files: [], byHand: [] as ByHand[] };

  const from = startOf(`${month}-01`);
  const [year, index] = month.split("-").map(Number);
  const to = startOf(index === 12 ? `${year + 1}-01-01` : `${year}-${String(index + 1).padStart(2, "0")}-01`);
  const [orders, files, reissued, refunds] = await Promise.all([
    Order.find(unsent(settings)).sort(byBillDate).select(FIELDS).lean<StoredOrder[]>(),
    Order.aggregate<{ _id: Date; bills: number; totalPaise: number; first: Date; last: Date }>([
      { $match: { "tally.fileAt": { $exists: true } } },
      {
        $group: {
          _id: "$tally.fileAt",
          bills: { $sum: 1 },
          totalPaise: { $sum: "$tally.totalPaise" },
          first: { $min: "$bill.issuedAt" },
          last: { $max: "$bill.issuedAt" },
        },
      },
      { $sort: { _id: -1 } },
    ]),
    Order.find({ "tally.fileAt": { $exists: true }, "bill.revision": { $gt: 0 }, "bill.issuedAt": { $gte: from, $lt: to } })
      .select(FIELDS)
      .lean<StoredOrder[]>(),
    Refund.find({ status: "processed", updatedAt: { $gte: from, $lt: to } })
      .populate("orderId", "number bill.issuedAt bill.revision")
      .lean<{ _id: unknown; amountPaise: number; updatedAt: Date; orderId: { _id: unknown; number: string; bill?: { issuedAt?: Date; revision?: number } } | null }[]>(),
  ]);

  const results = await outcomes(orders, settings);
  const waiting = new Map<string, Waiting>();
  const byHand: ByHand[] = [];
  let held = 0;
  for (const { order, outcome } of results) {
    if (outcome.kind === "waiting") {
      held += 1;
      const keys = new Map(outcome.missing.map((item) => ("pack" in item ? [item.pack, item.name] : [item.ledger, item.ledger])));
      for (const [key, name] of keys) waiting.set(key, { key, name, bills: (waiting.get(key)?.bills ?? 0) + 1 });
    }
    const at = order.bill?.issuedAt;
    if (outcome.kind === "by-hand" && at && at >= from && at < to)
      byHand.push({ key: String(order._id), orderId: String(order._id), bill: billNumber(order as { number: string }), at, paise: ownTotal(order), what: outcome.reason });
  }
  for (const order of reissued) {
    const number = billNumber(order as { number: string });
    if (number === order.tally?.number) continue;
    byHand.push({
      key: `reissued-${order._id}`,
      orderId: String(order._id),
      bill: number,
      at: order.bill!.issuedAt!,
      paise: order.tally?.totalPaise ?? 0,
      what: `In Tally as ${order.tally?.number}; given again as ${number} to ${order.bill?.name || order.address?.name || "the customer"}. Change that entry`,
    });
  }
  for (const refund of refunds) {
    // money back on an order that never got a bill was never a sale
    if (!refund.orderId?.bill?.issuedAt) continue;
    byHand.push({
      key: `refund-${refund._id}`,
      orderId: String(refund.orderId._id),
      bill: billNumber(refund.orderId),
      at: refund.updatedAt,
      paise: refund.amountPaise,
      what: "Refund: enter a credit note",
    });
  }
  // where each unnamed pack is edited
  const packs = await ProductVariant.find({ _id: { $in: [...waiting.keys()].filter((key) => /^[a-f\d]{24}$/.test(key)) } })
    .select("productId")
    .lean<{ _id: unknown; productId: unknown }[]>();
  for (const pack of packs) Object.assign(waiting.get(String(pack._id))!, { productId: String(pack.productId), packId: String(pack._id) });
  return {
    settings,
    unnamed,
    unrated,
    ready: readyOf(results),
    held,
    waiting: [...waiting.values()].sort((a, b) => b.bills - a.bills),
    files: files.map(({ _id, ...file }) => ({ fileAt: _id, ...file })),
    byHand: byHand.sort((a, b) => a.at.getTime() - b.at.getTime()),
  };
}
