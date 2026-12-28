import mongoose from "mongoose";
import { connectDB } from "../db/connect";
import { AuditLog, User } from "../db/models";
import { Address, CartLine, Order } from "../commerce/models";
import { ChatConversation, ChatMessage, ChatReceipt } from "../chat/models";
import { Notification, StockAlert, WishlistItem } from "../engagement/models";
import { ShoppingList } from "../lists/models";
import { ProductReview, ReviewReport } from "../reviews/models";
import { PushDevice } from "../push/models";
import { deleteFamily, familyOf, leaveFamily } from "../family/service";
import { buyerStays, removeBuyer } from "../wholesale/outside";

/** A reason the person can read as it is; any other error stays behind a general message. */
export class DeleteBlocked extends Error {}

/**
 * Why this account can't be deleted yet, or null. Shown on the page (so the button waits) and
 * checked again by `deleteAccount`, which is the only thing that deletes.
 */
export async function deleteBlocker(userId: string) {
  await connectDB();
  const user = await User.findById(userId).select("roles");
  if (!user) return "This account has already been deleted.";
  if ((user.roles as string[]).some((role) => role !== "customer"))
    return "This is a staff account. Ask an owner of the shop to close it.";
  if (
    await Order.exists({
      customerId: userId,
      orderStatus: { $in: ["placed", "confirmed"] },
      deliveryStatus: { $nin: ["delivered", "failed", "returned"] },
    })
  )
    return "You have an order that hasn’t been delivered yet. Once it arrives (or you cancel it), you can delete your account.";
  const family = await familyOf(userId);
  if (family && String(family.ownerId) === userId && family.adults.length > 1)
    return "You own a family with other adults. Remove them on the Family page first, then delete your account.";
  return buyerStays(userId);
}

/**
 * Deletes a customer's own account, for Google Play's account-deletion rule and the privacy policy.
 *
 * Gone: sign-ins and sessions, addresses, basket, saved items, notifications, devices, chats,
 * boards, reviews, and the family if they were its only adult (children's details with it).
 * Kept: past orders and their bills (tax law), and complaints and returns, which belong to an
 * order. A wholesale shop they bought for loses them; it is deleted with them when it never bought anything. The account itself stays as an empty, switched-off shell with no name, number or email,
 * so those records still point somewhere; the number and email are free to sign up with again.
 */
export async function deleteAccount(userId: string) {
  const blocker = await deleteBlocker(userId);
  if (blocker) throw new DeleteBlocked(blocker);
  const id = new mongoose.Types.ObjectId(userId);
  // a family has its own rules: leave it, or delete it when this was the only adult
  const family = await familyOf(userId);
  if (family) await (String(family.ownerId) === userId ? deleteFamily(userId) : leaveFamily(userId));
  await mongoose.connection.transaction(async (session) => {
    const { phone } = (await User.findById(id).select("phone").session(session)) ?? {};
    await removeBuyer(id, phone, session);
    const chats = await ChatConversation.distinct("_id", { customerId: id }).session(session);
    await ChatMessage.deleteMany({ conversationId: { $in: chats } }, { session });
    await ChatReceipt.deleteMany({ $or: [{ conversationId: { $in: chats } }, { userId: id }] }, { session });
    await ChatConversation.deleteMany({ customerId: id }, { session });
    const reviews = await ProductReview.distinct("_id", { customerId: id }).session(session);
    await ReviewReport.deleteMany({ $or: [{ reviewId: { $in: reviews } }, { reportedBy: id }] }, { session });
    await ProductReview.deleteMany({ customerId: id }, { session });
    await ShoppingList.deleteMany({ ownerId: id }, { session });
    await ShoppingList.updateMany({ collaborators: id }, { $pull: { collaborators: id } }, { session });
    for (const [model, field] of [
      [Address, "customerId"],
      [CartLine, "customerId"],
      [WishlistItem, "customerId"],
      [Notification, "userId"],
      [StockAlert, "userId"],
      [PushDevice, "userId"],
    ] as const)
      await (model as mongoose.Model<unknown>).deleteMany({ [field]: id }, { session });
    const auth = (name: string) => mongoose.connection.collection(name);
    await auth("authAccounts").deleteMany({ userId: id }, { session });
    await auth("authSessions").deleteMany({ userId: id }, { session });
    await User.updateOne(
      { _id: id },
      {
        $set: { name: "Deleted customer", active: false, emailVerified: false, phoneVerified: false, basketReminders: false },
        $unset: { phone: "", email: "", passwordHash: "", defaultAddressId: "", tallyAccessAt: "" },
      },
      { session },
    );
    await AuditLog.create([{ actorId: id, action: "profile.delete", target: userId, details: {} }], { session });
  });
}
