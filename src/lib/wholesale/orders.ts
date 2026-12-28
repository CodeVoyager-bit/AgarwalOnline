import { z } from "zod";
import { connectDB } from "../db/connect";
import { Sequence } from "../commerce/models";
import { formatPrice } from "../display";
import { notifyPermitted } from "../engagement/service";
import { UploadedEvidence } from "../evidence/models";
import { shopSettings } from "../settings/shop";
import { optionalField } from "../tax/gst";
import { WholesaleItem, WholesaleOrder, WholesaleShop } from "./models";
import { quantityProblem, rateFor, staffFloor, type Slab } from "./rates";
import { ratesOf, tellShop, toShop, type ShopDoc } from "./shops";
import { isId, note as audit, oid, Plain, recordId, together, worker, type Worker } from "./staff";
import { isTest } from "./switches";
import { countWords, UNIT_VALUES, type Mode, type OrderState, type Unit } from "./words";

export type Answer = "have" | "only" | "none";
export type OrderLine = {
  id: string;
  itemId?: string;
  name: string;
  unit: Unit;
  unitNote?: string;
  mrpPaise?: number;
  quantity: number;
  /** The shop's rate when it ordered; none for an item written in words. */
  ratePaise?: number;
  added: boolean;
  answer?: Answer;
  answerQuantity?: number;
  answerRatePaise?: number;
};
export type Order = {
  id: string;
  number: string;
  shopId: string;
  shopName: string;
  shopPhone?: string;
  byStaff: boolean;
  lines: OrderLine[];
  photoId?: string;
  note?: string;
  ifMissing: "send" | "call";
  status: OrderState;
  reply?: string;
  answeredAt?: Date;
  billId?: string;
  turn: number;
  test: boolean;
  createdAt: Date;
};
type LineDoc = Omit<OrderLine, "id" | "itemId" | "added"> & { _id: unknown; itemId?: unknown; added?: boolean };
type OrderDoc = Omit<Order, "id" | "shopId" | "shopName" | "shopPhone" | "lines" | "photoId" | "billId" | "byStaff" | "test"> & {
  _id: unknown;
  shopId: unknown;
  by: unknown;
  byStaff?: boolean;
  lines: LineDoc[];
  photoId?: unknown;
  billId?: unknown;
  test?: boolean;
};
const toOrder = (doc: OrderDoc, shop?: { name: string; phones?: string[] } | null): Order => ({
  id: String(doc._id),
  number: doc.number,
  shopId: String(doc.shopId),
  shopName: shop?.name ?? "A shop",
  shopPhone: shop?.phones?.[0],
  byStaff: Boolean(doc.byStaff),
  lines: doc.lines.map(({ _id, itemId, added, ...line }) => ({ ...line, id: String(_id), itemId: itemId ? String(itemId) : undefined, added: Boolean(added) })),
  photoId: doc.photoId ? String(doc.photoId) : undefined,
  note: doc.note,
  ifMissing: doc.ifMissing ?? "send",
  status: doc.status,
  reply: doc.reply,
  answeredAt: doc.answeredAt,
  billId: doc.billId ? String(doc.billId) : undefined,
  turn: doc.turn ?? 0,
  test: Boolean(doc.test),
  createdAt: doc.createdAt,
});

/** The lines as they stand: what was answered, or what was asked while nobody has answered. */
export const standing = (order: Pick<Order, "lines">) =>
  order.lines
    .map((line) => ({ ...line, quantity: line.answer ? (line.answerQuantity ?? 0) : line.quantity, ratePaise: line.answer ? line.answerRatePaise : line.ratePaise }))
    .filter((line) => line.quantity > 0);
export const orderTotal = (order: Pick<Order, "lines">) => standing(order).reduce((sum, line) => sum + line.quantity * (line.ratePaise ?? 0), 0);

const askedLine = z.object({
  itemId: recordId.optional(),
  /** An item written in words, when it isn't in the list. */
  name: optionalField(z.string().trim().max(120)),
  unit: z.enum(UNIT_VALUES).default("piece"),
  quantity: z.number({ error: "Quantity: enter a whole number." }).int("Quantity: enter a whole number.").min(1).max(10000),
});
export const orderInput = z.object({
  requestId: z.uuid(),
  lines: z.array(askedLine).max(300, "At most 300 lines on one order."),
  note: optionalField(z.string().trim().max(500)),
  ifMissing: z.enum(["send", "call"]).default("send"),
  photoId: recordId.optional(),
});
type ItemRow = { _id: unknown; name: string; unit: Unit; unitNote?: string; mrpPaise?: number; step: number; slabs: Slab[]; available?: boolean; lowestPaise?: number };

/** One order in, from the shop's phone or typed in by staff for a call, a WhatsApp or a paper list. */
async function takeOrder(shop: ReturnType<typeof toShop>, by: { id: string; staff: boolean }, mode: Mode, data: z.output<typeof orderInput>) {
  if (!data.lines.length && !data.photoId) throw new Plain("Add at least one item, write one in words, or add a photo of your list.");
  if (data.photoId && !(await UploadedEvidence.exists({ _id: data.photoId, ownerId: by.id, purpose: "wholesale-order" }))) throw new Plain("Add the photo again.");
  const items = new Map((await WholesaleItem.find({ _id: { $in: data.lines.flatMap((line) => line.itemId ?? []) } }).lean<ItemRow[]>()).map((item) => [String(item._id), item]));
  const own = await ratesOf(shop.id);
  const lines = data.lines.map((line) => {
    const item = line.itemId ? items.get(line.itemId) : undefined;
    if (line.itemId && !item) throw new Plain(`${line.name ?? "One item"} isn’t in our list any more. Take it off, or write it in words.`);
    if (!item) {
      if (!line.name) throw new Plain("Write the item’s name.");
      return { name: line.name, unit: line.unit, quantity: line.quantity };
    }
    // sets bind orders from the site; staff type what they were asked for
    const problem = by.staff ? null : quantityProblem(item, line.quantity);
    if (problem) throw new Plain(`${item.name}: ${problem}`);
    const { ratePaise } = rateFor(item, line.quantity, { ownPaise: own[line.itemId!], discountPercent: shop.discountPercent });
    return { itemId: item._id, name: item.name, unit: item.unit, unitNote: item.unitNote, mrpPaise: item.mrpPaise, quantity: line.quantity, ratePaise: ratePaise ?? undefined };
  });
  const { minimum } = await shopSettings("wholesale", true);
  const known = lines.reduce((sum, line) => sum + line.quantity * (line.ratePaise ?? 0), 0);
  // a list with something in words or on a photo has no total yet
  if (!by.staff && minimum && !data.photoId && lines.every((line) => line.ratePaise) && known < Number(minimum))
    throw new Plain(`The smallest order is ${formatPrice(Number(minimum))}. Yours is ${formatPrice(known)}.`);
  return together(async (session) => {
    const already = await WholesaleOrder.findOne({ requestId: data.requestId }).session(session).lean<OrderDoc>();
    if (already) return toOrder(already, shop);
    const test = isTest(mode, shop);
    const count = await Sequence.findOneAndUpdate({ key: `wholesale:order${test ? "-test" : ""}` }, { $inc: { value: 1 } }, { upsert: true, returnDocument: "after", session });
    const [order] = await WholesaleOrder.create(
      [
        {
          number: `${test ? "TEST-" : ""}WO-${String(count.value).padStart(5, "0")}`,
          shopId: shop.id,
          by: by.id,
          byStaff: by.staff || undefined,
          lines,
          photoId: data.photoId,
          note: data.note,
          ifMissing: data.ifMissing,
          requestId: data.requestId,
          test: test || undefined,
        },
      ],
      { session },
    );
    // the photo stays as long as the order does, not the usual few days
    if (data.photoId) await UploadedEvidence.updateOne({ _id: data.photoId }, { $unset: { expiresAt: "" } }, { session });
    if (!by.staff)
      await notifyPermitted(
        "wholesale:bill",
        {
          type: "order",
          title: `Wholesale order from ${shop.name}`,
          body: [`${lines.length} ${lines.length === 1 ? "item" : "items"}`, known ? formatPrice(known) : null, data.photoId ? "with a photo" : null].filter(Boolean).join(" · "),
          href: `/admin/wholesale/orders/${order._id}`,
        },
        session,
      );
    return toOrder(order.toObject(), shop);
  });
}
/** From the shop's own phone. The caller has checked that this person buys for this shop (viewer.ts). */
export const sendOrder = (userId: string, shop: ReturnType<typeof toShop>, mode: Mode, input: unknown) => takeOrder(shop, { id: userId, staff: false }, mode, orderInput.parse(input));
/** "Add an order": staff type in what a shop asked for on the phone, on WhatsApp or on paper. */
export async function addOrder(actorId: string, input: unknown) {
  const actor = await worker(actorId, "wholesale:bill");
  const { shopId, ...data } = orderInput.extend({ shopId: recordId }).parse(input);
  const shop = await WholesaleShop.findById(shopId).lean<ShopDoc>();
  if (!shop) throw new Plain("Choose the shop first.");
  return takeOrder(toShop(shop), { id: actor.id, staff: true }, actor.mode, data);
}

const answerInput = z.object({
  orderId: recordId,
  /** The copy of the order staff were looking at; if it has changed since, the answer is refused. */
  turn: z.number().int(),
  lines: z.array(
    z.object({ lineId: recordId, answer: z.enum(["have", "only", "none"], { error: "Answer every line first." }), quantity: z.number().int().min(0).max(10000).optional(), ratePaise: z.number().int().min(1).max(100_000_000).optional() }),
  ),
  added: z.array(askedLine.extend({ ratePaise: z.number({ error: "Enter a rate for what you added." }).int().min(1).max(100_000_000) })).max(100).default([]),
  reply: optionalField(z.string().trim().max(300)),
});
/** Staff can't go under their limit here either; the bill checks it again. */
function checkRate(actor: Worker, item: ItemRow | undefined, name: string, quantity: number, ratePaise: number, terms: { ownPaise?: number; discountPercent?: number }, limitPercent: number) {
  if (item?.mrpPaise && ratePaise > item.mrpPaise) throw new Plain(`${name}: ${formatPrice(ratePaise)} is above the MRP ${formatPrice(item.mrpPaise)}.`);
  if (actor.owner || !item) return;
  const floor = staffFloor(rateFor(item, quantity, terms), limitPercent, item.lowestPaise);
  if (floor != null && ratePaise < floor) throw new Plain(`${name}: the lowest you can give is ${formatPrice(floor)}. The owner can save a lower rate for this shop.`);
}
/**
 * What the shop will get, line by line. Fewer goods need no OK when the shop said "send the rest", and a lower
 * rate never does. A higher rate, a rate for something written in words, or an added item always waits for the shop.
 */
export async function answerOrder(actorId: string, input: unknown) {
  const actor = await worker(actorId, "wholesale:bill");
  const data = answerInput.parse(input);
  const { limitPercent } = await shopSettings("wholesale", true);
  return together(async (session) => {
    const doc = await WholesaleOrder.findById(data.orderId).session(session).lean<OrderDoc>();
    const shop = doc && (await WholesaleShop.findById(doc.shopId).session(session).lean<ShopDoc>());
    if (!doc || !shop) throw new Plain("That order isn’t there any more.");
    if (doc.turn !== data.turn || !["sent", "answered", "agreed"].includes(doc.status)) throw new Plain("Someone has already answered or changed this order. Reload the page to see it.");
    const own = await ratesOf(String(doc.shopId));
    const items = new Map(
      (await WholesaleItem.find({ _id: { $in: [...doc.lines.map((line) => line.itemId), ...data.added.map((line) => line.itemId)].filter(Boolean) } }).session(session).lean<ItemRow[]>()).map((item) => [String(item._id), item]),
    );
    const answers = new Map(data.lines.map((line) => [line.lineId, line]));
    let ask = false;
    let missing = false;
    // what staff added in an earlier answer is replaced by what this one adds
    const lines = doc.lines
      .filter((line) => !line.added)
      .map((line) => {
        const said = answers.get(String(line._id));
        if (!said) throw new Plain(`Answer every line first: ${line.name}.`);
        const quantity = said.answer === "none" ? 0 : said.answer === "have" ? line.quantity : (said.quantity ?? 0);
        if (said.answer === "only" && (quantity < 1 || quantity >= line.quantity)) throw new Plain(`${line.name}: “Only” needs a number below ${line.quantity}.`);
        if (quantity < line.quantity) missing = true;
        const ratePaise = quantity ? (said.ratePaise ?? line.ratePaise) : line.ratePaise;
        if (quantity && !ratePaise) throw new Plain(`${line.name}: enter its rate.`);
        if (quantity) {
          const key = String(line.itemId);
          checkRate(actor, items.get(key), line.name, quantity, ratePaise!, { ownPaise: own[key], discountPercent: shop.discountPercent }, limitPercent);
          if (!line.ratePaise || ratePaise! > line.ratePaise) ask = true;
        }
        return { ...line, answer: said.answer, answerQuantity: quantity, answerRatePaise: ratePaise };
      });
    const added = data.added.map((line) => {
      const item = line.itemId ? items.get(line.itemId) : undefined;
      const name = item?.name ?? line.name;
      if (!name) throw new Plain("Write the name of what you added.");
      checkRate(actor, item, name, line.quantity, line.ratePaise, { ownPaise: own[line.itemId ?? ""], discountPercent: shop.discountPercent }, limitPercent);
      return {
        ...(item ? { itemId: item._id } : {}),
        name,
        unit: item?.unit ?? line.unit,
        unitNote: item?.unitNote,
        mrpPaise: item?.mrpPaise,
        quantity: line.quantity,
        added: true,
        answer: "have" as const,
        answerQuantity: line.quantity,
        answerRatePaise: line.ratePaise,
      };
    });
    const all = [...lines, ...added];
    const nothing = all.every((line) => !line.answerQuantity);
    const waits = !nothing && (ask || added.length > 0 || (missing && doc.ifMissing === "call"));
    const status: OrderState = nothing ? "cancelled" : waits ? "answered" : "agreed";
    const now = new Date();
    const saved = await WholesaleOrder.findOneAndUpdate(
      { _id: doc._id, turn: data.turn },
      {
        $set: { lines: all, status, answeredBy: oid(actor.id), answeredAt: doc.answeredAt ?? now, ...(status === "agreed" ? { agreedAt: now } : {}), ...(data.reply ? { reply: data.reply } : {}) },
        ...(data.reply ? {} : { $unset: { reply: "" } }),
        $inc: { turn: 1 },
      },
      { session, returnDocument: "after" },
    ).lean<OrderDoc>();
    if (!saved) throw new Plain("Someone has already answered this order. Reload the page to see it.");
    const order = toOrder(saved, shop);
    await tellShop(
      shop,
      {
        title: nothing ? `Order ${order.number}: not available` : waits ? `Order ${order.number}: please check it` : `Order ${order.number} is being packed`,
        body: nothing
          ? "Sorry, we don’t have these right now."
          : `${formatPrice(orderTotal(order))}${missing ? " · some items aren’t available" : ""}${waits ? ". Open it and tap OK." : "."}`,
        href: `/wholesale/orders/${order.id}`,
      },
      session,
    );
    return order;
  });
}

const stepInput = z.object({ orderId: recordId, turn: z.coerce.number().int() });
const changed = () => new Plain("This order has changed. Reload the page to see it.");
/** The shop's OK, from its phone, or from staff when it said yes on a call. */
export async function agreeOrder(by: { userId: string; shopId?: string }, input: unknown) {
  const actor = by.shopId ? null : await worker(by.userId, "wholesale:bill");
  const { orderId, turn } = stepInput.parse(input);
  const doc = await WholesaleOrder.findOneAndUpdate(
    { _id: orderId, status: "answered", turn, ...(by.shopId ? { shopId: by.shopId } : {}) },
    { $set: { status: "agreed", agreedAt: new Date() }, $inc: { turn: 1 } },
    { returnDocument: "after" },
  ).lean<OrderDoc>();
  if (!doc) throw changed();
  if (actor) await audit(actor.id, "order.agree", orderId, { number: doc.number, how: "said yes on the phone" });
  else {
    const shop = await WholesaleShop.findById(doc.shopId).select("name").lean<{ name: string }>();
    await notifyPermitted("wholesale:bill", { type: "order", title: `${shop?.name ?? "The shop"} said OK`, body: `Order ${doc.number} can be packed.`, href: `/admin/wholesale/orders/${orderId}` });
  }
  return doc.number;
}
/** Until it is billed, either side can call an order off. */
export async function cancelOrder(by: { userId: string; shopId?: string }, input: unknown) {
  const actor = by.shopId ? null : await worker(by.userId, "wholesale:bill");
  const { orderId, turn } = stepInput.parse(input);
  const doc = await WholesaleOrder.findOneAndUpdate(
    // once the shop's goods are being packed, it calls us instead
    { _id: orderId, status: { $in: by.shopId ? ["sent", "answered"] : ["sent", "answered", "agreed"] }, turn, ...(by.shopId ? { shopId: by.shopId } : {}) },
    { $set: { status: "cancelled", cancelledBy: by.userId }, $inc: { turn: 1 } },
    { returnDocument: "after" },
  ).lean<OrderDoc>();
  if (!doc) throw changed();
  const shop = await WholesaleShop.findById(doc.shopId).select("name people").lean<{ name: string; people?: unknown[] }>();
  if (actor) {
    await audit(actor.id, "order.cancel", orderId, { number: doc.number });
    await tellShop(shop ?? {}, { title: `Order ${doc.number} was cancelled`, body: "Call us if that is a surprise.", href: `/wholesale/orders/${orderId}` });
  } else await notifyPermitted("wholesale:bill", { type: "order", title: `${shop?.name ?? "A shop"} cancelled an order`, body: `Order ${doc.number}.`, href: `/admin/wholesale/orders/${orderId}` });
  return doc.number;
}

/** Orders for the staff list, or one shop's own. */
export async function orderList({ status, shopId, q, limit = 300 }: { status?: OrderState | "open"; shopId?: string; q?: string; limit?: number } = {}) {
  await connectDB();
  const docs = await WholesaleOrder.find({
    ...(shopId ? { shopId } : {}),
    ...(status === "open" ? { status: { $in: ["sent", "answered", "agreed"] } } : status ? { status } : {}),
  })
    .sort(status === "sent" ? { createdAt: 1 } : { createdAt: -1 })
    .limit(limit)
    .lean<OrderDoc[]>();
  const shops = new Map((await WholesaleShop.find({ _id: { $in: docs.map((doc) => doc.shopId) } }).select("name phones").lean<{ _id: unknown; name: string; phones?: string[] }[]>()).map((shop) => [String(shop._id), shop]));
  const words = q?.trim().toLowerCase();
  return docs
    .map((doc) => toOrder(doc, shops.get(String(doc.shopId))))
    .filter((order) => !words || [order.number, order.shopName, order.shopPhone].some((value) => value?.toLowerCase().includes(words)));
}
/** One order; for a shop, only its own. */
export async function orderById(id: string, shopId?: string) {
  await connectDB();
  const doc = isId(id) ? await WholesaleOrder.findOne({ _id: id, ...(shopId ? { shopId } : {}) }).lean<OrderDoc>() : null;
  if (!doc) return null;
  return toOrder(doc, await WholesaleShop.findById(doc.shopId).select("name phones").lean<{ name: string; phones?: string[] }>());
}
/** Beside "Wholesale orders" in the menu. */
export const ordersToAnswer = async () => {
  await connectDB();
  return WholesaleOrder.countDocuments({ status: "sent" });
};
/** How long an unanswered order may wait before it turns red. */
export const LATE_MINUTES = 30;
export const isLate = (order: Pick<Order, "status" | "createdAt">, now = new Date()) => order.status === "sent" && now.getTime() - +new Date(order.createdAt) > LATE_MINUTES * 60_000;

/** What shops asked for and didn't get, most asked first: what to buy next. */
export async function wantedList(days = 60) {
  await connectDB();
  const docs = await WholesaleOrder.find({ createdAt: { $gte: new Date(Date.now() - days * 86_400_000) }, "lines.answer": { $in: ["none", "only"] } }).select("shopId lines createdAt").lean<OrderDoc[]>();
  const wanted = new Map<string, { name: string; unit: Unit; quantity: number; shops: Set<string>; last: Date }>();
  for (const doc of docs)
    for (const line of doc.lines) {
      const short = line.quantity - (line.answerQuantity ?? 0);
      if (!line.answer || line.answer === "have" || short <= 0) continue;
      const key = line.itemId ? String(line.itemId) : line.name.trim().toLowerCase();
      const row = wanted.get(key) ?? wanted.set(key, { name: line.name, unit: line.unit, quantity: 0, shops: new Set(), last: doc.createdAt }).get(key)!;
      row.quantity += short;
      row.shops.add(String(doc.shopId));
      if (doc.createdAt > row.last) row.last = doc.createdAt;
    }
  return [...wanted.values()]
    .map((row) => ({ name: row.name, asked: countWords(row.quantity, row.unit), quantity: row.quantity, shops: row.shops.size, last: row.last }))
    .sort((a, b) => b.shops - a.shops || b.quantity - a.quantity);
}
