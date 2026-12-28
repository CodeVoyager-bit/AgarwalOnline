import { z } from "zod";
import { connectDB } from "../db/connect";
import { User } from "../db/models";
import { hasPermission, type Role } from "../auth/permissions";
import { phoneSchema, tenDigitMobile } from "../auth/otp";
import { notifyPermitted } from "../engagement/service";
import { UploadedEvidence } from "../evidence/models";
import { newToken } from "../lists/service";
import { gstinField, optionalField } from "../tax/gst";
import { WholesaleInvite, WholesaleShop } from "./models";
import { shopClash, shopOf } from "./shops";
import { note, oid, Plain, recordId, together, worker } from "./staff";
import { inDays, INVITE_DAYS, isTest, wholesaleMode } from "./switches";
import { shopSettings } from "../settings/shop";
import { SHOP_KINDS, type ShopKind } from "./words";

/**
 * Two kinds of invitation, both an owner's yes given in advance. One for a mobile number: only that number can
 * register. One without: a link to share, and the first number to finish takes it. Either can be opened any
 * number of times; it is used up once, by the last tap of whoever registers.
 */
export type Invite = {
  id: string;
  code: string;
  phone?: string;
  shopId?: string;
  shopName?: string;
  note?: string;
  expiresAt: Date;
  createdAt: Date;
  test: boolean;
  state: "waiting" | "used" | "cancelled" | "ended";
  usedBy?: { id: string; name: string; phone?: string };
  usedAt?: Date;
};
type InviteDoc = Omit<Invite, "id" | "shopId" | "shopName" | "state" | "usedBy" | "test"> & { _id: unknown; shopId?: unknown; usedBy?: unknown; cancelledAt?: Date; open?: boolean; test?: boolean };
const stateOf = (doc: InviteDoc): Invite["state"] => (doc.usedAt ? "used" : doc.cancelledAt ? "cancelled" : doc.expiresAt < new Date() ? "ended" : "waiting");
const toInvite = (doc: InviteDoc): Invite => ({
  id: String(doc._id),
  code: doc.code,
  phone: doc.phone,
  shopId: doc.shopId ? String(doc.shopId) : undefined,
  note: doc.note,
  expiresAt: doc.expiresAt,
  createdAt: doc.createdAt,
  test: Boolean(doc.test),
  state: stateOf(doc),
  usedAt: doc.usedAt,
});
/** Numbers of people who never joined aren't kept for ever. */
const removal = (expiresAt: Date) => inDays(90, expiresAt);

const phoneField = z.string().transform(tenDigitMobile).pipe(phoneSchema);
const inviteInput = z.object({ phone: optionalField(phoneField), note: optionalField(z.string().trim().max(80)), shopId: recordId.optional() });
/** Makes an invitation, or gives back the open one for that number with a fresh 30 days. */
export async function makeInvite(actorId: string, input: unknown): Promise<Invite> {
  const actor = await worker(actorId, "settings:write");
  const data = inviteInput.parse(input);
  if (data.shopId && !data.phone) throw new Plain("Enter their mobile number. A khata must open only for the person you mean.");
  const shop = data.shopId ? await WholesaleShop.findById(data.shopId).select("name test").lean<{ _id: unknown; name: string; test?: boolean }>() : null;
  if (data.shopId && !shop) throw new Plain("That shop isn’t in the list any more.");
  if (data.phone) {
    const user = await User.findOne({ phone: data.phone }).select("name roles active").lean<{ _id: unknown; name: string; roles: Role[]; active?: boolean }>();
    if (user && user.active === false) throw new Plain("The account with this number is switched off.");
    if (user && hasPermission(user.roles, "wholesale:bill")) throw new Plain(`${user.name} works here, so they already see wholesale.`);
    const theirs = user ? await shopOf(String(user._id)) : null;
    if (theirs) throw new Plain(`This number already buys for ${theirs.name}.`);
  }
  const expiresAt = inDays(INVITE_DAYS);
  const open = data.phone ? await WholesaleInvite.findOne({ phone: data.phone, open: true }) : null;
  if (open) {
    open.set({ expiresAt, removeAt: removal(expiresAt), ...(data.shopId ? { shopId: data.shopId } : {}), ...(data.note ? { note: data.note } : {}) });
    await open.save();
    await note(actor.id, "invite.again", open._id, { for: shop?.name ?? data.note });
    return { ...toInvite(open.toObject()), shopName: shop?.name };
  }
  const invite = await WholesaleInvite.create({
    code: newToken(),
    phone: data.phone,
    note: data.note ?? shop?.name,
    shopId: data.shopId,
    sentBy: actor.id,
    expiresAt,
    removeAt: removal(expiresAt),
    test: isTest(actor.mode, shop) || undefined,
  });
  await note(actor.id, "invite.make", invite._id, { kind: data.phone ? "for a number" : "a link to share", for: shop?.name ?? data.note });
  return { ...toInvite(invite.toObject()), shopName: shop?.name };
}
/** The same link, for 30 more days. */
export async function inviteAgain(actorId: string, inviteId: string) {
  const actor = await worker(actorId, "settings:write");
  const expiresAt = inDays(INVITE_DAYS);
  const doc = await WholesaleInvite.findOneAndUpdate({ _id: recordId.parse(inviteId), open: true }, { $set: { expiresAt, removeAt: removal(expiresAt) } }, { returnDocument: "after" });
  if (!doc) throw new Plain("That invitation has been used or cancelled. Make a new one.");
  await note(actor.id, "invite.again", inviteId, { for: doc.note });
}
export async function cancelInvite(actorId: string, inviteId: string) {
  const actor = await worker(actorId, "settings:write");
  const doc = await WholesaleInvite.findOneAndUpdate({ _id: recordId.parse(inviteId), open: true }, { $set: { cancelledAt: new Date(), open: false } });
  if (!doc) throw new Plain("That invitation has already been used or cancelled.");
  await note(actor.id, "invite.cancel", inviteId, { for: doc.note });
}
export async function inviteList(shopId?: string): Promise<Invite[]> {
  await connectDB();
  const docs = await WholesaleInvite.find(shopId ? { shopId } : {}).sort({ createdAt: -1 }).limit(300).lean<InviteDoc[]>();
  const [users, shops] = await Promise.all([
    User.find({ _id: { $in: docs.flatMap((doc) => doc.usedBy ?? []) } }).select("name phone").lean<{ _id: unknown; name: string; phone?: string }[]>(),
    WholesaleShop.find({ _id: { $in: docs.flatMap((doc) => doc.shopId ?? []) } }).select("name").lean<{ _id: unknown; name: string }[]>(),
  ]);
  const people = new Map(users.map((user) => [String(user._id), { id: String(user._id), name: user.name, phone: user.phone }]));
  const names = new Map(shops.map((shop) => [String(shop._id), shop.name]));
  return docs.map((doc) => ({ ...toInvite(doc), shopName: names.get(String(doc.shopId)), usedBy: people.get(String(doc.usedBy)) }));
}

/** What the link's page needs: the invitation, and whether it can be used yet. */
export async function inviteByCode(code: string) {
  await connectDB();
  const doc = /^[A-Za-z0-9_-]{24}$/.test(code) ? await WholesaleInvite.findOne({ code }).lean<InviteDoc>() : null;
  if (!doc) return null;
  const [shop, settings] = await Promise.all([
    doc.shopId ? WholesaleShop.findById(doc.shopId).select("name test").lean<{ name: string; test?: boolean }>() : null,
    shopSettings("wholesale", true),
  ]);
  const open = settings.mode === "live" && Boolean(settings.open);
  return { ...toInvite(doc), shopName: shop?.name, usedById: doc.usedBy ? String(doc.usedBy) : null, ready: open || (settings.mode !== "off" && Boolean(shop?.test)) };
}
/** An open invitation for a number, for someone who signs in without the link. */
export async function inviteForPhone(phone?: string) {
  if (!phone) return null;
  await connectDB();
  const doc = await WholesaleInvite.findOne({ phone, open: true, expiresAt: { $gt: new Date() } }).select("code").lean<{ code: string }>();
  return doc?.code ?? null;
}

/** Whether this number may go on, asked before a code is sent to it. Only staff and switched-off accounts stop. */
export async function numberProblem(phone: string) {
  const user = await User.findOne({ phone }).select("roles active").lean<{ roles: Role[]; active?: boolean }>();
  if (user && (user.active === false || hasPermission(user.roles, "wholesale:bill"))) return "This number can’t register here. Please call us.";
  return null;
}
type Confirmed = { _id: unknown; name: string; phone?: string; phoneVerified?: boolean; roles: Role[] };
async function confirmedUser(userId: string) {
  const user = await User.findOne({ _id: userId, active: true }).select("name phone phoneVerified roles").lean<Confirmed>();
  if (!user?.phone || !user.phoneVerified) throw new Plain("Check your mobile number with a code first.");
  if (hasPermission(user.roles, "wholesale:bill")) throw new Plain("You work here, so you already see wholesale.");
  return { ...user, phone: user.phone };
}
const shopName = z.string().trim().min(2, "Enter your shop’s name.").max(80);

/**
 * The last tap. The invitation, the shop and the person are saved together, and the invitation only while it is
 * still open, so of two people tapping at once one gets in and the other is told it has been used.
 */
export async function takeInvitation(userId: string, input: { code: string; shopName?: unknown }) {
  const user = await confirmedUser(userId);
  if (await shopOf(userId)) return; // already buys for a shop: straight in, and the link stays unused
  const mode = await wholesaleMode(true);
  try {
    await together(async (session) => {
      const invite = await WholesaleInvite.findOneAndUpdate(
        { code: input.code, open: true, expiresAt: { $gt: new Date() } },
        { $set: { open: false, usedBy: user._id, usedAt: new Date() }, $unset: { removeAt: "" } },
        { session, returnDocument: "after" },
      ).lean<InviteDoc>();
      if (!invite) throw new Plain("This invitation has been used or has ended. Ask us for your own.");
      if (invite.phone && invite.phone !== user.phone) throw new Plain("This invitation is for another mobile number.");
      // the shop it was made for, or the one staff already keep under this very number, which they have just shown is theirs
      const known = await WholesaleShop.findOneAndUpdate(invite.shopId ? { _id: invite.shopId } : { phones: user.phone }, { $addToSet: { people: user._id } }, { session, returnDocument: "after" });
      let shop = known;
      if (known && !invite.shopId && ["pending", "declined"].includes(known.status)) {
        await WholesaleShop.updateOne({ _id: known._id }, { $set: { status: "approved" }, $unset: { reason: "" } }, { session });
      }
      if (invite.shopId && !known) throw new Plain("The shop this invitation was for isn’t in our list any more. Please call us.");
      if (!shop)
        [shop] = await WholesaleShop.create(
          [{ name: shopName.parse(input.shopName), ownerName: user.name.slice(0, 80), phones: [user.phone], people: [user._id], status: "approved", createdBy: user._id }],
          { session },
        );
      await note(userId, "invite.use", invite._id, { shop: shop.name, name: user.name }, session);
      await notifyPermitted(
        "settings:write",
        { type: "system", title: `${user.name} registered for wholesale`, body: `${shop.name}. If this isn’t who you invited, open the shop and remove them.`, href: `/admin/wholesale/shops/${shop._id}#people` },
        session,
      );
    });
  } catch (error) {
    throw shopClash(error);
  }
  return mode;
}

const askInput = z
  .object({
    name: shopName,
    kind: optionalField(z.enum(SHOP_KINDS.map((kind) => kind.value) as [ShopKind, ...ShopKind[]])),
    ownerName: z.string().trim().min(2, "Enter your name.").max(80),
    address: z.string().trim().min(5, "Enter your shop’s address.").max(300),
    town: z.string().trim().min(2, "Enter your town.").max(60),
    gstin: optionalField(gstinField),
    photoId: recordId.optional(),
  })
  .refine((data) => data.gstin || data.photoId, "Add your GSTIN, or a photo of your shop from outside.");
/** Asking without an invitation. It waits for an owner; a declined shop can correct it and send it again. */
export async function askForShop(userId: string, input: unknown) {
  const user = await confirmedUser(userId);
  const settings = await shopSettings("wholesale", true);
  if (settings.mode !== "live" || !settings.open) throw new Plain("We aren’t open for this yet.");
  const mine = await shopOf(userId);
  if (mine && mine.status !== "declined") throw new Plain("You have already asked. We’ll tell you as soon as it’s checked.");
  const data = askInput.parse({ ...(input as object), ...(mine?.photoId && !(input as { photoId?: string }).photoId ? { photoId: mine.photoId } : {}) });
  if (data.photoId && data.photoId !== mine?.photoId) {
    // theirs, and kept as long as the shop is, not the usual few days
    const photo = await UploadedEvidence.updateOne({ _id: data.photoId, ownerId: userId, purpose: "wholesale-shop" }, { $unset: { expiresAt: "" } });
    if (!photo.matchedCount) throw new Plain("Add the photo again.");
  }
  const tell = (title: string, body: string, shopId: unknown) => notifyPermitted("settings:write", { type: "system", title, body, href: `/admin/wholesale/shops/${shopId}` });
  if (mine) {
    await WholesaleShop.updateOne({ _id: mine.id, status: "declined" }, { $set: { ...data, status: "pending" }, $unset: { reason: "" } });
    await note(userId, "shop.ask", mine.id, { shop: data.name, again: true });
    return tell(`${data.name} asked for wholesale again`, `${user.name}, ${data.town}.`, mine.id);
  }
  // staff already keep a shop under this number: whether this person may see its khata is the owner's to say
  const known = await WholesaleShop.findOneAndUpdate({ phones: user.phone }, { $set: { asking: user._id } }).select("name");
  if (known) {
    await note(userId, "shop.ask", known._id, { shop: known.name, already: true });
    return tell(`${user.name} asks to buy for ${known.name}`, "The number is this shop’s own. Open it to let them in.", known._id);
  }
  try {
    const shop = await WholesaleShop.create({ ...data, phones: [user.phone], people: [user._id], status: "pending", createdBy: oid(userId) });
    await note(userId, "shop.ask", shop._id, { shop: data.name });
    await tell(`${data.name} asks to buy wholesale`, `${user.name}, ${data.town}. Look at it and say yes or no.`, shop._id);
  } catch (error) {
    throw shopClash(error);
  }
}
/** They asked, and staff already keep a shop under their number: it waits for the owner. */
export const isAsking = async (userId: string) => {
  await connectDB();
  return Boolean(await WholesaleShop.exists({ asking: userId }));
};
