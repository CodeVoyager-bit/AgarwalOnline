import type mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "../db/connect";
import { User } from "../db/models";
import { hasPermission, type Role } from "../auth/permissions";
import { phoneSchema, tenDigitMobile } from "../auth/otp";
import { formatPrice } from "../display";
import { notify } from "../engagement/service";
import { escapeRegex } from "../escape-regex";
import { gstinField, optionalField } from "../tax/gst";
import { khataTotals } from "./khata-service";
import { WholesaleItem, WholesaleShop, WholesaleShopRate } from "./models";
import { clashOn, isId, note, Plain, recordId, together, worker } from "./staff";
import { SHOP_KINDS, SHOP_STATE_LABELS, type ShopKind, type ShopState } from "./words";

export type Shop = {
  id: string;
  name: string;
  kind?: ShopKind;
  ownerName?: string;
  phones: string[];
  people: string[];
  address?: string;
  town?: string;
  pin?: string;
  gstin?: string;
  photoId?: string;
  /** An account that asked to buy for this shop. */
  asking?: string;
  status: ShopState;
  reason?: string;
  creditLimitPaise: number;
  creditDays: number;
  allowNext: boolean;
  discountPercent: number;
  notes?: string;
  test: boolean;
  createdAt: Date;
};
export type ShopDoc = Omit<Shop, "id" | "people" | "phones" | "photoId" | "asking" | "allowNext" | "test"> & {
  _id: unknown;
  phones?: string[];
  people?: unknown[];
  photoId?: unknown;
  asking?: unknown;
  allowNext?: boolean;
  test?: boolean;
};
export const toShop = (doc: ShopDoc): Shop => ({
  id: String(doc._id),
  name: doc.name,
  kind: doc.kind,
  ownerName: doc.ownerName,
  phones: [...(doc.phones ?? [])],
  people: (doc.people ?? []).map(String),
  address: doc.address,
  town: doc.town,
  pin: doc.pin,
  gstin: doc.gstin,
  photoId: doc.photoId ? String(doc.photoId) : undefined,
  asking: doc.asking ? String(doc.asking) : undefined,
  status: doc.status,
  reason: doc.reason,
  creditLimitPaise: doc.creditLimitPaise ?? 0,
  creditDays: doc.creditDays ?? 0,
  allowNext: Boolean(doc.allowNext),
  discountPercent: doc.discountPercent ?? 0,
  notes: doc.notes,
  test: Boolean(doc.test),
  createdAt: doc.createdAt,
});

export async function shopById(id: string) {
  await connectDB();
  const doc = isId(id) ? await WholesaleShop.findById(id).lean<ShopDoc>() : null;
  return doc ? toShop(doc) : null;
}
/** Every shop with what it owes, by name: the counter's picker and the owner's list. */
export async function shopList() {
  await connectDB();
  const docs = await WholesaleShop.find().sort({ name: 1 }).lean<ShopDoc[]>();
  const totals = await khataTotals(docs.map((doc) => doc._id));
  return docs.map((doc) => {
    const khata = totals.get(String(doc._id));
    return { ...toShop(doc), owedPaise: khata?.owedPaise ?? 0, latePaise: khata?.latePaise ?? 0, nextDue: khata?.nextDue ?? null };
  });
}
export type ShopRow = Awaited<ReturnType<typeof shopList>>[number];

/** For the workspace search: shops by name, owner, town, number or GSTIN. */
export async function findShops(raw: string, limit: number) {
  await connectDB();
  const digits = tenDigitMobile(raw);
  const pattern = { $regex: escapeRegex(raw), $options: "i" };
  const rows = await WholesaleShop.find({
    $or: [{ name: pattern }, { ownerName: pattern }, { town: pattern }, { gstin: pattern }, ...(digits.length >= 4 ? [{ phones: { $regex: digits } }] : [])],
  })
    .sort({ name: 1 })
    .limit(limit)
    .lean<ShopDoc[]>();
  return rows.map((row) => ({
    id: `wholesale.${row._id}`,
    kind: "wholesale" as const,
    title: row.name,
    hint: [row.town, row.phones?.[0], SHOP_STATE_LABELS[row.status]].filter(Boolean).join(" · "),
    href: `/admin/wholesale/shops/${row._id}`,
  }));
}

const text = (max: number) => optionalField(z.string().trim().max(max));
export const shopFields = z.object({
  name: z.string().trim().min(2, "Enter the shop’s name.").max(80),
  kind: optionalField(z.enum(SHOP_KINDS.map((kind) => kind.value) as [ShopKind, ...ShopKind[]])),
  ownerName: text(80),
  address: text(300),
  town: text(60),
  pin: optionalField(z.string().trim().regex(/^\d{6}$/, "PIN code: six digits.")),
  gstin: optionalField(gstinField),
});
/** "98200 12345, +91 98200 54321" as separate ten-digit numbers. */
export const phonesField = z
  .string()
  .default("")
  .transform((value) => [...new Set(value.split(/[,;\n/]/).map(tenDigitMobile).filter(Boolean))])
  .pipe(z.array(phoneSchema).max(5, "At most five numbers for one shop."));
export const shopClash = (error: unknown) => {
  const field = clashOn(error);
  if (field === "phones") return new Plain("That mobile number belongs to another wholesale shop. One number can be in only one shop.");
  if (field === "people") return new Plain("That person already buys for another wholesale shop.");
  return error;
};

/** Another shop that looks like this one: the same GSTIN, or the same name in the same town. */
async function lookalike(data: { name: string; town?: string; gstin?: string }, not?: string) {
  const others = await WholesaleShop.find({
    ...(not ? { _id: { $ne: not } } : {}),
    $or: [...(data.gstin ? [{ gstin: data.gstin }] : []), { name: { $regex: `^${escapeRegex(data.name)}$`, $options: "i" } }],
  })
    .select("name town gstin")
    .limit(5)
    .lean<{ name: string; town?: string; gstin?: string }[]>();
  const same = others.find((other) => (data.gstin && other.gstin === data.gstin) || !data.town || !other.town || other.town.toLowerCase() === data.town.toLowerCase());
  return same ? `${same.name}${same.town ? `, ${same.town}` : ""} is already in the list${data.gstin && same.gstin === data.gstin ? " with this GSTIN" : ""}. Check it isn’t the same shop.` : null;
}

/** Adds a shop, or saves its details. Anyone who bills may add one at the counter; managers edit. A test shop is an owner's. */
export async function saveShop(actorId: string, shopId: string | null, input: unknown) {
  const actor = await worker(actorId, shopId ? "wholesale:manage" : "wholesale:bill");
  const data = shopFields.extend({ phones: phonesField, test: z.string().optional(), notes: text(1000) }).parse(input);
  const { test, phones, ...fields } = data;
  const twin = await lookalike(fields, shopId ?? undefined);
  try {
    if (!shopId) {
      const [shop] = await WholesaleShop.create([
        { ...fields, ...(phones.length ? { phones } : {}), test: (actor.owner && test === "on") || undefined, status: "approved", createdBy: actor.id },
      ]);
      await note(actor.id, "shop.add", shop._id, { shop: fields.name });
      return { id: String(shop._id), warning: twin };
    }
    const changes = {
      name: fields.name,
      ...Object.fromEntries((["kind", "ownerName", "address", "town", "pin", "gstin", "notes"] as const).map((key) => [key, fields[key]])),
      phones: phones.length ? phones : undefined,
    };
    const before = await WholesaleShop.findOneAndUpdate(
      { _id: recordId.parse(shopId) },
      { $set: Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)), $unset: Object.fromEntries(Object.entries(changes).filter(([, value]) => value === undefined).map(([key]) => [key, ""])) },
      { runValidators: true },
    ).lean<ShopDoc>();
    if (!before) throw new Plain("That shop isn’t in the list any more.");
    await note(actor.id, "shop.edit", shopId, { shop: fields.name, ...(before.gstin !== fields.gstin ? { gstinBefore: before.gstin ?? "none", gstin: fields.gstin ?? "none" } : {}) });
    return { id: shopId, warning: twin };
  } catch (error) {
    throw shopClash(error);
  }
}

const DECISIONS = {
  approve: { from: ["pending", "declined"], to: "approved", title: "Your wholesale account is open", body: "You can see your rates and send orders now." },
  decline: { from: ["pending"], to: "declined", title: "About your wholesale account", body: "" },
  pause: { from: ["approved"], to: "paused", title: "Your wholesale account is paused", body: "" },
  resume: { from: ["paused"], to: "approved", title: "Your wholesale account is open again", body: "You can order again." },
} as const;
export type Decision = keyof typeof DECISIONS;
/** The owner approves, declines, pauses or reopens a shop. Its people are told, with the reason when there is one. */
export async function decideShop(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const data = z
    .object({ shopId: recordId, decision: z.enum(Object.keys(DECISIONS) as [Decision, ...Decision[]]), reason: z.string().trim().max(300).optional() })
    .parse(input);
  const step = DECISIONS[data.decision];
  const why = data.decision === "decline" || data.decision === "pause";
  if (why && (data.reason?.length ?? 0) < 3) throw new Plain("Write a reason. The shop sees it.");
  return together(async (session) => {
    const shop = await WholesaleShop.findOneAndUpdate(
      { _id: data.shopId, status: { $in: step.from } },
      { $set: { status: step.to, decidedAt: new Date(), decidedBy: actor.id, ...(why ? { reason: data.reason } : {}) }, ...(why ? {} : { $unset: { reason: "" } }) },
      { session, returnDocument: "after" },
    );
    if (!shop) throw new Plain("This shop has already changed. Reload the page.");
    await note(actor.id, `shop.${data.decision}`, data.shopId, { shop: shop.name, reason: why ? data.reason : undefined }, session);
    await tellShop(shop, { title: step.title, body: why ? data.reason! : step.body, href: "/wholesale" }, session);
    return { name: shop.name as string };
  });
}
/** A notification to everyone who signs in for a shop. */
export async function tellShop(shop: { people?: unknown[] | null }, message: { title: string; body: string; href: string }, session?: mongoose.ClientSession) {
  for (const userId of shop.people ?? []) await notify({ userId, type: "system", ...message }, session);
}

/** Udhaar and the shop's own discount: the owner's. A limit needs days. */
export async function saveTerms(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const data = z
    .object({
      shopId: recordId,
      creditLimitPaise: z.number({ error: "Udhaar limit: enter an amount in rupees, or 0 for none." }).int().min(0).max(100_000_000_00),
      creditDays: z.coerce.number({ error: "Days to pay: enter a whole number." }).int().min(0).max(120, "Days to pay: at most 120."),
      discountPercent: z.coerce.number({ error: "Discount: enter a percent, like 3." }).min(0).max(50, "Discount: at most 50%."),
      allowNext: z.string().optional(),
    })
    .parse(input);
  if (data.creditLimitPaise && !data.creditDays) throw new Plain("Enter how many days they get to pay, like 15.");
  const after = { creditLimitPaise: data.creditLimitPaise, creditDays: data.creditDays, discountPercent: data.discountPercent, allowNext: data.allowNext === "on" };
  const before = await WholesaleShop.findOneAndUpdate({ _id: data.shopId }, { $set: after }).lean<ShopDoc>();
  if (!before) throw new Plain("That shop isn’t in the list any more.");
  await note(actor.id, "shop.terms", data.shopId, {
    shop: before.name,
    before: `${formatPrice(before.creditLimitPaise ?? 0)}, ${before.creditDays ?? 0} days, ${before.discountPercent ?? 0}% off`,
    after: `${formatPrice(after.creditLimitPaise)}, ${after.creditDays} days, ${after.discountPercent}% off${after.allowNext ? ", next bill allowed" : ""}`,
  });
}

export type OwnRate = { itemId: string; name: string; ratePaise: number };
/** A shop's own rates by item, for the counter, its orders and its page. */
export async function ratesOf(shopId: string): Promise<Record<string, number>> {
  await connectDB();
  const rows = await WholesaleShopRate.find({ shopId }).select("itemId ratePaise").lean<{ itemId: unknown; ratePaise: number }[]>();
  return Object.fromEntries(rows.map((row) => [String(row.itemId), row.ratePaise]));
}
/** The owner saves a rate for one shop and item, however low, or takes it off again (a blank rate). */
export async function saveShopRate(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const data = z.object({ shopId: recordId, itemId: recordId, ratePaise: z.number({ error: "Rate: enter an amount in rupees." }).int().min(1).max(100_000_000).optional() }).parse(input);
  const [shop, item] = await Promise.all([
    WholesaleShop.findById(data.shopId).select("name test").lean<{ name: string; test?: boolean }>(),
    WholesaleItem.findById(data.itemId).select("name mrpPaise").lean<{ name: string; mrpPaise?: number }>(),
  ]);
  if (!shop || !item) throw new Plain("Choose a shop and an item from the list.");
  if (data.ratePaise == null) await WholesaleShopRate.deleteOne({ shopId: data.shopId, itemId: data.itemId });
  else {
    if (item.mrpPaise && data.ratePaise > item.mrpPaise) throw new Plain(`That is above the MRP ${formatPrice(item.mrpPaise)}.`);
    await WholesaleShopRate.updateOne(
      { shopId: data.shopId, itemId: data.itemId },
      { $set: { ratePaise: data.ratePaise, setBy: actor.id }, $unset: { test: "" } },
      { upsert: true },
    );
  }
  await note(actor.id, "rate.shop", data.shopId, { shop: shop.name, item: item.name, rate: data.ratePaise ? formatPrice(data.ratePaise) : "removed" });
}

export type Person = { id: string; name: string; phone?: string; email?: string; confirmed: boolean };
/** The people who sign in for a shop. */
export async function peopleOf(shop: Shop): Promise<Person[]> {
  if (!shop.people.length) return [];
  const users = await User.find({ _id: { $in: shop.people } }).select("name phone email phoneVerified").lean<{ _id: unknown; name: string; phone?: string; email?: string; phoneVerified?: boolean }[]>();
  return users.map((user) => ({ id: String(user._id), name: user.name, phone: user.phone, email: user.email, confirmed: Boolean(user.phone && user.phoneVerified) }));
}
/** The owner lets an Agarwal Online customer buy for a shop: they get the wholesale side the next time they open it. */
export async function addPerson(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const { shopId, phone } = z.object({ shopId: recordId, phone: z.string().transform(tenDigitMobile).pipe(phoneSchema) }).parse(input);
  const user = await User.findOne({ phone, active: true }).select("name roles").lean<{ _id: unknown; name: string; roles: Role[] }>();
  if (!user) throw new Plain("Nobody has an account with that number yet. Send them an invitation instead.");
  if (hasPermission(user.roles, "wholesale:bill")) throw new Plain(`${user.name} works here, so they already see wholesale.`);
  try {
    const shop = await WholesaleShop.findOneAndUpdate({ _id: shopId }, { $addToSet: { people: user._id }, $unset: { asking: "" } }).select("name");
    if (!shop) throw new Plain("That shop isn’t in the list any more.");
    await note(actor.id, "shop.person-add", shopId, { shop: shop.name, person: user.name });
    await tellShop({ people: [user._id] }, { title: "You can buy wholesale now", body: `You can order for ${shop.name} at wholesale rates.`, href: "/wholesale" });
    return { name: user.name };
  } catch (error) {
    throw shopClash(error);
  }
}
/** Their wholesale side closes at once; their Agarwal Online account stays. */
export async function removePerson(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const { shopId, userId } = z.object({ shopId: recordId, userId: recordId }).parse(input);
  const shop = await WholesaleShop.findOneAndUpdate({ _id: shopId }, { $pull: { people: userId } }).select("name");
  if (shop) await note(actor.id, "shop.person-remove", shopId, { shop: shop.name, person: userId });
}
/** The shop an account buys for, whatever its state. */
export async function shopOf(userId: string) {
  await connectDB();
  const doc = await WholesaleShop.findOne({ people: userId }).lean<ShopDoc>();
  return doc ? toShop(doc) : null;
}
/** Which of these customers buy wholesale: the badge and filter in Customers. */
export async function wholesalers(userIds?: unknown[]) {
  await connectDB();
  const shops = await WholesaleShop.find(userIds ? { people: { $in: userIds } } : { "people.0": { $exists: true } }).select("name people").lean<{ _id: unknown; name: string; people?: unknown[] }[]>();
  return new Map(shops.flatMap((shop) => (shop.people ?? []).map((id) => [String(id), { id: String(shop._id), name: shop.name }] as const)));
}
