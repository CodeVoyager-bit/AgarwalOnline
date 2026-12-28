import type mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "../db/connect";
import { istDate } from "../commerce/delivery";
import { formatPrice } from "../display";
import { dueDate, khataState, type KhataEntryLike, type KhataKind } from "./khata";
import { WholesaleBill, WholesaleKhata, WholesaleShop } from "./models";
import { note, oid, Plain, recordId, together, worker } from "./staff";
import { isTest } from "./switches";
import { CASH_CEILING_PAISE, PAY_WAY_VALUES, type PayWay } from "./words";

export type KhataRow = KhataEntryLike & { method?: PayWay; note?: string; byName?: string };
type KhataDoc = { _id: unknown; shopId: unknown; kind: KhataKind; amountPaise: number; at: Date; dueAt?: Date; billId?: unknown; clearsId?: unknown; method?: PayWay; note?: string; byName?: string };
const toRow = (doc: KhataDoc): KhataRow => ({
  id: String(doc._id),
  kind: doc.kind,
  amountPaise: doc.amountPaise,
  at: doc.at,
  dueAt: doc.dueAt ?? null,
  billId: doc.billId ? String(doc.billId) : null,
  clearsId: doc.clearsId ? String(doc.clearsId) : null,
  method: doc.method,
  note: doc.note,
  byName: doc.byName,
});
/** A shop's whole khata, oldest entry first. */
export async function khataOf(shopId: unknown, session?: mongoose.ClientSession) {
  await connectDB();
  const docs = await WholesaleKhata.find({ shopId }).sort({ at: 1, _id: 1 }).session(session ?? null).lean<KhataDoc[]>();
  const entries = docs.map(toRow);
  return { entries, state: khataState(entries) };
}
/** What each shop owes and what is late: one read however many shops. */
export async function khataTotals(shopIds: unknown[]) {
  const docs = await WholesaleKhata.find({ shopId: { $in: shopIds } }).sort({ at: 1, _id: 1 }).select("shopId kind amountPaise at dueAt billId clearsId").lean<KhataDoc[]>();
  return new Map([...Map.groupBy(docs, (doc) => String(doc.shopId))].map(([id, rows]) => [id, khataState(rows.map(toRow))]));
}

/**
 * Holds the shop for this save: every bill, return and khata entry writes its row, so of two at once the second
 * waits and then sees what the first one did.
 */
export const holdShop = (shopId: unknown, session: mongoose.ClientSession) =>
  WholesaleShop.findByIdAndUpdate(shopId, { $inc: { turn: 1 } }, { session, returnDocument: "after" });

/** Cash taken from a shop today, with its bills and on its khata. */
export async function cashToday(shopId: unknown, session: mongoose.ClientSession, now = new Date()) {
  const start = new Date(`${istDate(now)}T00:00:00+05:30`);
  const [bills, khata] = [
    await WholesaleBill.find({ shopId, kind: "bill", createdAt: { $gte: start }, cancelled: { $exists: false } }).select("paid").session(session).lean<{ paid: { method: PayWay; amountPaise: number }[] }[]>(),
    await WholesaleKhata.find({ shopId, kind: "payment", method: "cash", billId: { $exists: false }, at: { $gte: start } }).select("amountPaise").session(session).lean<{ amountPaise: number }[]>(),
  ];
  return (
    bills.flatMap((bill) => bill.paid).reduce((sum, part) => sum + (part.method === "cash" ? part.amountPaise : 0), 0) -
    khata.reduce((sum, entry) => sum + entry.amountPaise, 0)
  );
}
export const CASH_WORDS = "Cash of ₹2,00,000 or more can’t be taken from one person in a day. Take the rest by UPI, bank or cheque.";

const amount = z.number({ error: "Enter an amount in rupees." }).int().min(1, "Enter an amount in rupees.").max(100_000_000_00, "That amount is too large.");
const entryInput = z.object({
  shopId: recordId,
  requestId: z.uuid(),
  kind: z.enum(["payment", "opening", "less", "more"]),
  amountPaise: amount,
  method: z.enum(PAY_WAY_VALUES, { error: "Choose how they paid." }).optional(),
  note: z.string().trim().max(200).optional(),
  /** Days until an old balance has to be paid. */
  days: z.coerce.number().int().min(0).max(365).optional(),
});
/**
 * One entry in a shop's khata. Anyone who bills can take a payment; an old balance and corrections are the
 * owner's. Nothing is ever changed or removed: a mistake is put right with another entry that says why.
 */
export async function addEntry(actorId: string, input: unknown) {
  const data = entryInput.parse(input);
  const actor = await worker(actorId, data.kind === "payment" ? "wholesale:bill" : "settings:write");
  if (data.kind === "payment" && !data.method) throw new Plain("Choose how they paid.");
  if ((data.kind === "less" || data.kind === "more") && (data.note?.length ?? 0) < 3) throw new Plain("Write why, so you both remember: “2 boxes taken back” or “Payment typed twice”.");
  return together(async (session) => {
    const shop = await holdShop(data.shopId, session);
    if (!shop) throw new Plain("That shop isn’t in the list any more.");
    // a second tap: looked for once the shop is held, so two at once can't both find nothing
    if (await WholesaleKhata.exists({ requestId: data.requestId }).session(session)) return { ...(await khataOf(shop._id, session)).state, name: shop.name as string };
    if (data.method === "cash" && (await cashToday(shop._id, session)) + data.amountPaise >= CASH_CEILING_PAISE) throw new Plain(CASH_WORDS);
    if (data.kind === "opening" && (await WholesaleKhata.exists({ shopId: shop._id, kind: "opening" }).session(session)))
      throw new Plain("This shop’s old balance is already in. Correct it with “Add” or “Take off” and say why.");
    const now = new Date();
    const owes = data.kind === "opening" || data.kind === "more";
    await WholesaleKhata.create(
      [
        {
          shopId: shop._id,
          kind: data.kind,
          amountPaise: owes ? data.amountPaise : -data.amountPaise,
          at: now,
          ...(owes ? { dueAt: dueDate(now, data.days ?? shop.creditDays) } : {}),
          ...(data.kind === "payment" ? { method: data.method } : {}),
          ...(data.note ? { note: data.note } : {}),
          by: oid(actor.id),
          byName: actor.name,
          requestId: data.requestId,
          test: isTest(actor.mode, shop) || undefined,
        },
      ],
      { session },
    );
    const { state } = await khataOf(shop._id, session);
    await note(actor.id, `khata.${data.kind}`, data.shopId, { shop: shop.name, amount: formatPrice(data.amountPaise), nowOwes: formatPrice(state.owedPaise), note: data.note }, session);
    return { ...state, name: shop.name as string };
  });
}
