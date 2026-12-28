import type mongoose from "mongoose";
import { khataOf } from "./khata-service";
import { WholesaleBill, WholesaleInvite, WholesaleItem, WholesaleOrder, WholesaleShop, WholesaleShopRate } from "./models";
import { shopOf } from "./shops";

/*
 * What the rest of the app may ask of wholesale's records: joining two accounts, deleting one, and naming a
 * record in the audit log. Everything else outside this folder has no way to them.
 */
type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Nobody buys for two shops, so two accounts that each buy for one can't become one account. */
export const bothBuy = async (a: Id, b: Id) => Boolean((await WholesaleShop.exists({ people: a })) && (await WholesaleShop.exists({ people: b })));
/** The shop one account buys for, or asked to, becomes the other account's. */
export async function moveBuyer(from: Id, into: Id, session: Session) {
  if (await WholesaleShop.exists({ people: from }).session(session)) {
    await WholesaleShop.updateOne({ people: from }, { $addToSet: { people: into } }, { session });
    await WholesaleShop.updateOne({ people: from }, { $pull: { people: from } }, { session });
  }
  await WholesaleShop.updateMany({ asking: from }, { $set: { asking: into } }, { session });
}

/** Why someone who buys for a shop can't delete their account yet: its khata must be settled while there is someone to settle it with. */
export async function buyerStays(userId: string) {
  const shop = await shopOf(userId);
  if (!shop || shop.people.length > 1) return null;
  if (await WholesaleOrder.exists({ shopId: shop.id, status: { $in: ["sent", "answered", "agreed"] } }))
    return `${shop.name} has a wholesale order that isn’t finished yet. Once it is billed or cancelled, you can delete your account.`;
  if ((await khataOf(shop.id)).state.owedPaise) return `${shop.name}’s wholesale khata isn’t clear yet. Settle it with us first, then delete your account.`;
  return null;
}
/** The account is going: its shop loses it, and goes with it when it never bought anything. Bills stay, by law. */
export async function removeBuyer(id: Id, phone: string | undefined, session: Session) {
  const shop = await shopOf(String(id));
  if (shop) {
    const bought = (await WholesaleBill.exists({ shopId: shop.id }).session(session)) ?? (await WholesaleOrder.exists({ shopId: shop.id }).session(session));
    if (shop.people.length === 1 && !bought && !(await khataOf(shop.id, session)).entries.length) {
      await WholesaleShopRate.deleteMany({ shopId: shop.id }, { session });
      await WholesaleShop.deleteOne({ _id: shop.id }, { session });
    } else await WholesaleShop.updateOne({ _id: shop.id }, { $pull: { people: id } }, { session });
  }
  await WholesaleShop.updateMany({ asking: id }, { $unset: { asking: "" } }, { session });
  if (phone) await WholesaleInvite.deleteMany({ phone, open: true }, { session });
  await WholesaleInvite.updateMany({ usedBy: id }, { $unset: { phone: "", note: "" } }, { session });
}

const NAMED = [
  { model: WholesaleShop, field: "name", kind: "Wholesale shop", folder: "shops" },
  { model: WholesaleItem, field: "name", kind: "Wholesale item", folder: "items" },
  { model: WholesaleBill, field: "number", kind: "Wholesale bill", folder: "bills" },
  { model: WholesaleOrder, field: "number", kind: "Wholesale order", folder: "orders" },
];
type Row = { _id: unknown; name?: string; number?: string };
/** The wholesale records among these ids, by name, with the staff page each lives on. */
export const namedRecords = async (ids: unknown[]) =>
  (
    await Promise.all(
      NAMED.map(async ({ model, field, kind, folder }) =>
        ((await model.find({ _id: { $in: ids } }).select(field).lean()) as Row[]).map((row) => ({
          id: String(row._id),
          kind,
          name: String(row.name ?? row.number),
          href: `/admin/wholesale/${folder}/${row._id}`,
        })),
      ),
    )
  ).flat();
/** The ids of wholesale records whose name or number matches. */
export const recordsMatching = async (term: RegExp | { $regex: string; $options?: string }) =>
  (await Promise.all(NAMED.map(async ({ model, field }) => ((await model.find({ [field]: term }).select("_id").limit(50).lean()) as Row[]).map((row) => row._id)))).flat();
