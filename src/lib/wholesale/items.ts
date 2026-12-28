import { z } from "zod";
import { connectDB } from "../db/connect";
import { formatPrice } from "../display";
import { photoUrl } from "../catalog/photos";
import { gstRateField, hsnField, optionalField } from "../tax/gst";
import { WholesaleItem, WholesaleShopRate } from "./models";
import { rateProblem, rateSchema, rateWords, type Slab } from "./rates";
import { clashOn, note, Plain, recordId, together, worker } from "./staff";
import { UNIT_VALUES, type Unit } from "./words";

export type Item = {
  id: string;
  name: string;
  photo?: string;
  category?: string;
  unit: Unit;
  unitNote?: string;
  mrpPaise?: number;
  step: number;
  slabs: Slab[];
  gstRatePercent?: number;
  hsnCode?: string;
  tallyName?: string;
  shortCode?: string;
  barcode?: string;
  available: boolean;
  test: boolean;
  /** Only when an owner asked. */
  costPaise?: number;
  lowestPaise?: number;
};
type ItemDoc = Omit<Item, "id" | "test"> & { _id: unknown; test?: boolean };
/** `lowest` and cost are left out unless the reader may see them: shops never, staff only the limit it makes. */
const toItem = (doc: ItemDoc, owner: boolean): Item => ({
  id: String(doc._id),
  name: doc.name,
  photo: doc.photo,
  category: doc.category,
  unit: doc.unit,
  unitNote: doc.unitNote,
  mrpPaise: doc.mrpPaise,
  step: doc.step ?? 1,
  slabs: (doc.slabs ?? []).map(({ minQuantity, pricePaise }) => ({ minQuantity, pricePaise })),
  gstRatePercent: doc.gstRatePercent,
  hsnCode: doc.hsnCode,
  tallyName: doc.tallyName,
  shortCode: doc.shortCode,
  barcode: doc.barcode,
  available: doc.available !== false,
  test: Boolean(doc.test),
  ...(owner ? { costPaise: doc.costPaise, lowestPaise: doc.lowestPaise } : {}),
});

/** The whole wholesale list, by name. A few hundred short lines: pages search it in the browser. */
export async function itemList({ owner = false, limits = false }: { owner?: boolean; /** With each item's lowest rate, which staff are held to. */ limits?: boolean } = {}): Promise<Item[]> {
  await connectDB();
  const docs = await WholesaleItem.find()
    .select(owner ? "+costPaise" : limits ? "" : "-lowestPaise")
    .sort({ name: 1 })
    .lean<ItemDoc[]>();
  return docs.map((doc) => ({ ...toItem(doc, owner), ...(limits ? { lowestPaise: doc.lowestPaise } : {}) }));
}
export async function itemById(id: string, owner: boolean) {
  await connectDB();
  const doc = await WholesaleItem.findById(id).select(owner ? "+costPaise" : "").lean<ItemDoc>();
  return doc ? toItem(doc, owner) : null;
}

const blankText = (max: number) => optionalField(z.string().trim().max(max));
const optionalPaise = (label: string) => z.number({ error: `${label}: enter an amount in rupees.` }).int().min(1, `${label}: enter an amount in rupees.`).max(100_000_000).optional();
/** One item however it was typed: its form, or a row of the Excel sheet. */
export const itemSchema = z.object({
  name: z.string().trim().min(2, "Enter the item’s name.").max(120),
  category: blankText(60),
  unit: z.enum(UNIT_VALUES, { error: "Choose what one of it is: a piece, a dozen, a box." }),
  unitNote: blankText(40),
  mrpPaise: optionalPaise("MRP"),
  step: z.coerce.number({ error: "Sold in sets of: enter a whole number." }).int("Sold in sets of: enter a whole number.").min(1).max(1000),
  /** Empty: no rate yet. */
  slabs: z.array(z.object({ minQuantity: z.number(), pricePaise: z.number() })),
  gstRatePercent: optionalField(gstRateField),
  hsnCode: optionalField(hsnField),
  tallyName: blankText(100),
  shortCode: optionalField(z.string().trim().toUpperCase().max(20)),
  barcode: blankText(40),
  photo: optionalField(photoUrl),
  costPaise: optionalPaise("Cost"),
  lowestPaise: optionalPaise("Lowest rate"),
});
export type ItemInput = z.infer<typeof itemSchema>;

/** The item as it may be saved, or a plain message: its rates in order, none above MRP, and the lowest rate below them. */
export function checkedItem(input: unknown): ItemInput {
  const item = itemSchema.parse(input);
  if (item.slabs.length) {
    const rate = rateSchema.parse({ step: item.step, slabs: item.slabs });
    const problem = rateProblem(rate, item.mrpPaise);
    if (problem) throw new Plain(problem);
    if (item.lowestPaise && item.lowestPaise > rate.slabs[0].pricePaise) throw new Plain("The lowest rate is above the normal rate.");
  }
  return item;
}

const sameRates = (a: { step: number; slabs: Slab[] }, b: { step: number; slabs: Slab[] }) => a.step === b.step && rateWords(a) === rateWords(b);
/** Blank fields are taken off the item, not stored as empty. */
export function setAndUnset(fields: Record<string, unknown>) {
  const entries = Object.entries(fields);
  return {
    $set: Object.fromEntries(entries.filter(([, value]) => value !== undefined)),
    $unset: Object.fromEntries(entries.filter(([, value]) => value === undefined).map(([key]) => [key, ""])),
  };
}
const itemClash = (error: unknown) => (clashOn(error) === "shortCode" ? new Plain("Another item already has that short code.") : error);

/**
 * Adds an item or saves changes to one. Staff who manage wholesale may add an item with its first rate and edit
 * its details; only an owner changes a rate that is already there, or sees and sets cost and the lowest rate.
 * When a rate goes up, the answer says how many shops have a rate of their own for it: theirs doesn't move by itself.
 */
export async function saveItem(actorId: string, itemId: string | null, input: unknown) {
  const actor = await worker(actorId, "wholesale:manage");
  const { costPaise, lowestPaise, ...item } = checkedItem(input);
  const mine = actor.owner ? { costPaise, lowestPaise } : {};
  if (!itemId) {
    try {
      const created = await WholesaleItem.create({ ...item, ...mine, test: actor.mode === "testing" || undefined, createdBy: actor.id });
      await note(actor.id, "item.add", created._id, { item: item.name, rates: item.slabs.length ? rateWords(item) : undefined });
      return { id: String(created._id), raised: null, warning: belowCost(item.slabs, costPaise) };
    } catch (error) {
      throw itemClash(error);
    }
  }
  const before = await WholesaleItem.findById(recordId.parse(itemId)).select("+costPaise").lean<ItemDoc>();
  if (!before) throw new Plain("That item isn’t in the list any more.");
  const old = { step: before.step, slabs: before.slabs };
  if (!actor.owner && before.slabs.length && !sameRates(old, item)) throw new Plain("Only an owner can change a rate that is already set. Everything else can be saved.");
  try {
    await WholesaleItem.updateOne({ _id: itemId }, setAndUnset({ ...item, ...mine }));
  } catch (error) {
    throw itemClash(error);
  }
  const [was, now] = [before.slabs[0]?.pricePaise, item.slabs[0]?.pricePaise];
  await note(actor.id, "item.edit", itemId, {
    item: item.name,
    ...(sameRates(old, item) ? {} : { before: before.slabs.length ? rateWords(old) : "none", after: item.slabs.length ? rateWords(item) : "none" }),
  });
  const shops = was && now && now > was ? await WholesaleShopRate.countDocuments({ itemId }) : 0;
  return { id: itemId, raised: shops ? { shops, from: was!, to: now! } : null, warning: actor.owner ? belowCost(item.slabs, costPaise) : null };
}
function belowCost(slabs: Slab[], costPaise?: number) {
  const low = slabs.at(-1)?.pricePaise;
  return low && costPaise && low < costPaise ? `The lowest rate, ${formatPrice(low)}, is below your cost of ${formatPrice(costPaise)}.` : null;
}

/** After a normal rate went up: the shops with their own rate for the item go up by the same percent, never above MRP. */
export async function raiseShopRates(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const { itemId, from, to } = z.object({ itemId: recordId, from: z.coerce.number().int().min(1), to: z.coerce.number().int().min(1) }).parse(input);
  if (to <= from) throw new Plain("The rate didn’t go up.");
  const item = await WholesaleItem.findById(itemId).select("name mrpPaise").lean<{ name: string; mrpPaise?: number }>();
  if (!item) throw new Plain("That item isn’t in the list any more.");
  const rates = await WholesaleShopRate.find({ itemId }).select("ratePaise").lean<{ _id: unknown; ratePaise: number }[]>();
  await WholesaleShopRate.bulkWrite(
    rates.map((rate) => ({
      updateOne: {
        // only if nobody changed it meanwhile
        filter: { _id: rate._id, ratePaise: rate.ratePaise } as never,
        update: { $set: { ratePaise: Math.min(Math.round((rate.ratePaise * to) / from), item.mrpPaise ?? Infinity), setBy: actor.id } } as never,
      },
    })),
  );
  await note(actor.id, "rate.raise", itemId, { item: item.name, shops: rates.length, from, to });
  return { shops: rates.length };
}
/** The shops that have their own rate for an item, for the question above and the item's page. */
export async function shopsWithRate(itemId: string) {
  await connectDB();
  const rows = await WholesaleShopRate.find({ itemId }).populate("shopId", "name").lean<{ ratePaise: number; shopId: { _id: unknown; name: string } | null }[]>();
  return rows.flatMap((row) => (row.shopId ? [{ id: String(row.shopId._id), name: row.shopId.name, ratePaise: row.ratePaise }] : []));
}

/** "Not available now": shops see the label, staff can still bill it. */
export async function setAvailable(actorId: string, input: unknown) {
  const actor = await worker(actorId, "wholesale:manage");
  const { itemId, available } = z.object({ itemId: recordId, available: z.enum(["yes", "no"]) }).parse(input);
  const item = await WholesaleItem.findByIdAndUpdate(itemId, { $set: { available: available === "yes" } }).select("name");
  if (!item) throw new Plain("That item isn’t in the list any more.");
  await note(actor.id, "item.available", itemId, { item: item.name, available });
}

/** Takes an item off the wholesale list with the shops' own rates for it. Bills and orders keep its name and rate; Agarwal Online's product isn't touched. */
export async function deleteItem(actorId: string, itemId: string) {
  const actor = await worker(actorId, "settings:write");
  await together(async (session) => {
    const item = await WholesaleItem.findByIdAndDelete(recordId.parse(itemId), { session });
    if (!item) return;
    await WholesaleShopRate.deleteMany({ itemId }, { session });
    await note(actor.id, "item.delete", itemId, { item: item.name }, session);
  });
}
