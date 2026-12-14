"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import type { MutationState } from "@/lib/commerce/actions";
import { Order } from "@/lib/commerce/models";
import { shopperSees } from "@/lib/commerce/incognito";
import { addLinesToBasket, objectId } from "@/lib/commerce/service";
import { connectDB } from "@/lib/db/connect";
import { log } from "@/lib/logger";

/** The home page's Order again: the whole of a past order into the basket in one tap. */
export async function orderAgainAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requirePermission("order:own");
    const orderId = objectId.parse(form.get("orderId"));
    await connectDB();
    const order = await Order.findOne({ _id: orderId, customerId: user.id, ...shopperSees() })
      .select("items.variantId items.quantity items.orderedQuantity")
      .lean<{ items: { variantId: unknown; quantity: number; orderedQuantity?: number }[] }>();
    if (!order) return { error: "This order is unavailable." };
    // atLeast: a pack already in the basket is raised to what the order had, not added to, so a second tap changes nothing
    const result = await addLinesToBasket(
      user.id,
      order.items.map((item) => ({ variantId: item.variantId, quantity: item.orderedQuantity ?? item.quantity })),
      { atLeast: true },
    );
    revalidatePath("/", "layout");
    return { success: `${result.added} item${result.added === 1 ? "" : "s"} in your basket${result.skipped ? ` · ${result.skipped} unavailable` : ""}.` };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "UNAUTHENTICATED") return { error: "Please sign in again to continue." };
    // the basket's own plain sentences ("A basket can hold…") reach the shopper; anything else goes to the log
    if (/^(A basket|Too many basket|Order exceeds)/.test(message)) return { error: message };
    log("error", "commerce.unexpected-error", { error: e });
    return { error: "Unable to save. Please try again." };
  }
}
