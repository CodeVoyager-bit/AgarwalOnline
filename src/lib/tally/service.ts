import { billNumber } from "../commerce/bill";
import { AGARWAL, orderBillList, sellerOf } from "../commerce/bill-split";
import { istDate } from "../commerce/delivery";
import { Order } from "../commerce/models";
import { connectDB } from "../db/connect";
import { AuditLog, Product, ProductVariant } from "../db/models";
import { notDeleted } from "../catalog/deleted";
import { inclusiveTax } from "../documents/invoice";
import { factsOf, lineFacts } from "../documents/line-facts";
import { CODCollection } from "../operations/models";
import { Refund } from "../payments/models";
import { SHOP_STATE, stateName } from "../tax/gst";
import { taxProfile } from "../tax/profile";
import { tallyUser } from "./access";
import { tallySettings, type TallySettings } from "./settings";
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
  await tallyUser(actorId);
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
  await tallyUser(actorId);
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
export type Waiting = { key: string; name: string; packId?: string; bills: number };

/** Everything the Tally page shows, with the month whose by-hand entries are wanted ("2026-12"). */
export async function tallyOverview(month: string) {
  const settings = await tallySettings();
  const from = startOf(`${month}-01`);
  const [year, index] = month.split("-").map(Number);
  const to = startOf(index === 12 ? `${year + 1}-01-01` : `${year}-${String(index + 1).padStart(2, "0")}-01`);
  const [unnamed, unrated, providerBills] = await Promise.all([
    ProductVariant.countDocuments({ ...notDeleted, active: { $ne: false }, tallyName: { $in: [null, ""] } }),
    Product.countDocuments({ ...notDeleted, status: "published", gstRatePercent: null }),
    // whether providers billed anything in their own name that month (their sales, never in a file)
    Order.exists({ providerBills: { $elemMatch: { issuedAt: { $gte: from, $lt: to } } } }).then(Boolean),
  ]);
  if (!settings) return { settings, unnamed, unrated, providerBills, ready: [] as Voucher[], held: 0, waiting: [] as Waiting[], files: [], byHand: [] as ByHand[] };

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
      for (const [key, name] of keys)
        waiting.set(key, { key, name, packId: /^[a-f\d]{24}$/.test(key) ? key : undefined, bills: (waiting.get(key)?.bills ?? 0) + 1 });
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
  return {
    settings,
    unnamed,
    unrated,
    providerBills,
    ready: readyOf(results),
    held,
    waiting: [...waiting.values()].sort((a, b) => b.bills - a.bills),
    files: files.map(({ _id, ...file }) => ({ fileAt: _id, ...file })),
    byHand: byHand.sort((a, b) => a.at.getTime() - b.at.getTime()),
  };
}

export type NamesShown = "missing" | "waiting" | "unrated" | "all";
export const NAMES_AT_ONCE = 50;

/**
 * Packs with their names in Tally, to fill in: those with none, those bills are waiting for, those whose
 * product has no GST rate, or all. ponytail: every pack is read and searched here (under a thousand); page it
 * in the database if the shop grows past a few thousand.
 */
export async function tallyNames({ q, show }: { q: string; show: NamesShown }) {
  const settings = await tallySettings();
  const waiting = new Set<string>();
  if (show === "waiting" && settings)
    for (const { outcome } of await outcomes(await Order.find(unsent(settings)).select(FIELDS).lean<StoredOrder[]>(), settings))
      if (outcome.kind === "waiting") for (const item of outcome.missing) if ("pack" in item) waiting.add(item.pack);
  const packs = await ProductVariant.find(
    show === "waiting"
      ? // a pack since taken off sale can still have a bill waiting
        { _id: { $in: [...waiting] } }
      : { ...notDeleted, active: { $ne: false }, ...(show === "missing" ? { tallyName: { $in: [null, ""] } } : {}) },
  )
    .select("sku label tallyName productId")
    .lean<{ _id: unknown; sku: string; label: string; tallyName?: string; productId: unknown }[]>();
  const products = new Map(
    (
      await Product.find({ _id: { $in: packs.map((pack) => pack.productId) } })
        .select("name.en status hsnCode gstRatePercent")
        .lean<{ _id: unknown; name: { en: string }; status: string; hsnCode?: string; gstRatePercent?: number | null }[]>()
    ).map((product) => [String(product._id), product]),
  );
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = packs
    .flatMap((pack) => {
      const product = products.get(String(pack.productId));
      if (show === "unrated" && (product?.status !== "published" || product.gstRatePercent != null)) return [];
      const row = {
        id: String(pack._id),
        name: product?.name.en ?? "Item no longer in the shop",
        label: pack.label,
        sku: pack.sku,
        tallyName: pack.tallyName ?? "",
        rate: product?.gstRatePercent ?? null,
        hsn: product?.hsnCode,
      };
      const text = `${row.name} ${row.label} ${row.sku} ${row.tallyName}`.toLowerCase();
      return words.every((word) => text.includes(word)) ? [row] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.label.localeCompare(b.label));
  return { rows: rows.slice(0, NAMES_AT_ONCE), total: rows.length };
}

/** Agarwal's bill on an order as someone types it into Tally: its figures and the buyer's name, and no other detail of theirs. */
export async function tallyBill(orderId: string) {
  if (!/^[a-f\d]{24}$/.test(orderId)) return null;
  await connectDB();
  const order = await Order.findOne({ _id: orderId, "bill.issuedAt": { $exists: true } }).select(FIELDS).lean<StoredOrder>();
  const entry = order && orderBillList(order).find((bill) => bill.key === AGARWAL);
  if (!order || !entry) return null;
  const items = order.items.filter((line) => sellerOf(line) === AGARWAL);
  const [facts, packs, collection] = await Promise.all([
    lineFacts(items),
    ProductVariant.find({ _id: { $in: items.map((line) => line.variantId) } })
      .select("tallyName")
      .lean<{ _id: unknown; tallyName?: string }[]>(),
    CODCollection.findOne({ orderId }).select("method").lean<{ method?: "cash" | "upi" }>(),
  ]);
  const names = new Map(packs.map((pack) => [String(pack._id), pack.tallyName]));
  // a cash memo, given before the shop's GSTIN was saved, charged no GST
  const taxed = Boolean(order.bill?.seller?.gstin);
  const rates = items.map((line) => (taxed ? (factsOf(line, facts).gstRatePercent ?? null) : null));
  const tax = inclusiveTax(
    items.map((line, index) => ({ linePaise: line.linePaise, rate: rates[index] })),
    entry.discountPaise,
    entry.deliveryPaise,
  );
  return {
    number: billNumber(order as { number: string }),
    at: order.bill!.issuedAt!,
    buyer: order.bill!.name || order.address?.name || "Customer",
    gstin: order.bill!.gstin || undefined,
    paidBy: order.paymentMethod !== "cod" ? "online" : collection?.method === "upi" ? "by UPI" : "in cash",
    lines: items.flatMap((line, index) =>
      line.quantity > 0
        ? [
            {
              key: `${index}`,
              name: `${line.name}, ${line.label}`,
              tallyName: names.get(String(line.variantId)),
              hsn: factsOf(line, facts).hsnCode,
              rate: rates[index],
              quantity: line.quantity,
              paise: tax.rows[index].taxable,
            },
          ]
        : [],
    ),
    totals: [
      ...(tax.delivery ? [{ label: "Delivery, before GST", paise: tax.delivery.taxable }] : []),
      ...tax.summary.flatMap(({ rate, cgst, sgst }) =>
        rate ? [{ label: `CGST ${rate / 2}%`, paise: cgst }, { label: `SGST ${rate / 2}%`, paise: sgst }] : [],
      ),
    ],
    totalPaise: entry.totalPaise,
  };
}
