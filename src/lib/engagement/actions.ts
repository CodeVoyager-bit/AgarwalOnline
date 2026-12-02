"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, requirePermission } from "../auth/session";
import type { MutationState } from "../commerce/actions";
import { markNotification, setWishlist, toggleWishlist } from "./service";
import { setStockAlert } from "./stock-alerts";
import { returnPath } from "../return-path";
import { log } from "../logger";

export async function wishlistAction(
  state: MutationState,
  form: FormData,
): Promise<MutationState> {
  const user = await currentUser();
  if (!user) {
    // back to the product or list they were on after signing in, not the home page
    const back = returnPath(form.get("then"));
    redirect(back ? `/login?then=${encodeURIComponent(back)}` : "/login");
  }
  try {
    // "want" is what the heart asked for; a form from before it existed still toggles
    const want = form.get("want");
    const saved =
      want === "1" || want === "0"
        ? await setWishlist(user.id, form.get("productId"), want === "1")
        : await toggleWishlist(user.id, form.get("productId"));
    // no revalidatePath: in an action it re-renders the whole page the shopper is on. The heart has
    // shown the tap already (wishlist-button.tsx); other pages read Saved afresh when visited.
    return { success: saved ? "Saved" : "Removed", saved };
  } catch (e) {
    // the heart keeps showing what is really saved: an empty heart here used to mean "still saved"
    const unavailable = e instanceof Error && e.message === "This product is unavailable.";
    if (!unavailable) log("warn", "wishlist.failed", { error: e });
    return { error: unavailable ? "This product is unavailable." : "Unable to update your wishlist.", saved: state.saved };
  }
}

/** "Tell me when it's back" on a sold-out pack, and "Don't tell me" to take it back. */
export async function stockAlertAction(_state: MutationState, form: FormData): Promise<MutationState> {
  const user = await currentUser();
  if (!user) {
    const back = returnPath(form.get("then"));
    redirect(back ? `/login?then=${encodeURIComponent(back)}` : "/login");
  }
  try {
    const on = await setStockAlert(user.id, form.get("variantId"), form.get("want") === "1");
    revalidatePath("/products/[slug]", "page");
    // the button's own line says "We'll tell you when it's back" now: this says how
    return { success: on ? "One notification when it’s back: in the bell, and on your phone if notifications are on." : "Okay, we won’t." };
  } catch (e) {
    const unavailable = e instanceof Error && e.message === "This product is unavailable.";
    if (!unavailable) log("warn", "stock-alert.set-failed", { error: e });
    return { error: unavailable ? "This product is unavailable." : "Couldn’t save that. Try again." };
  }
}

export async function notificationAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("profile:own");
    await markNotification(user.id, {
      notificationId: form.get("notificationId") || undefined,
    });
    // the header bell and the You tab carry the unread count on every page
    revalidatePath("/", "layout");
    return { success: "Notifications updated." };
  } catch {
    return { error: "Unable to update notifications." };
  }
}
