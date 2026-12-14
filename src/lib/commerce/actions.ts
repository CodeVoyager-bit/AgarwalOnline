"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { currentUser, requirePermission } from "../auth/session";
import { Address } from "./models";
import { ServiceArea } from "../db/models";
import {
  setCartLine,
  objectId,
  checkout,
  cancelOrder,
  reorder,
} from "./service";
import { plainMessage } from "../form-errors";
import { sendClaimCode } from "../auth/claim";
import { log } from "../logger";
import { saveForLater } from "./save-for-later";
export type MutationState = {
  error?: string;
  success?: string;
  saved?: boolean;
};
function errorMessage(e: unknown) {
  if (e instanceof z.ZodError) return plainMessage(e);
  const message = e instanceof Error ? e.message : "";
  // the codes the permission checks throw, said the way a customer would understand them
  if (message === "UNAUTHENTICATED") return "Please sign in again to continue.";
  if (message === "FORBIDDEN") return "Your account can’t do this. Please sign in with the right account.";
  if (/^(Select|Cash|This|Your|Too many basket|A basket|Insufficient|Order exceeds|Delivery is closed)/.test(message))
    return message;
  // the customer sees a plain sentence; the real cause goes to the server log
  log("error", "commerce.unexpected-error", { error: e });
  return "Unable to save. Please try again.";
}
export async function cartAction(
  state: MutationState,
  form: FormData,
): Promise<MutationState> {
  const result = await quickAddAction(state, form);
  if (!result.error) revalidatePath("/", "layout");
  return result;
}
/** "Save for later" on the basket: into the Wishlist, out of the basket. Signed-in shoppers only. */
export async function saveForLaterAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("profile:own");
    await saveForLater(user.id, form.get("variantId"));
    revalidatePath("/", "layout");
    revalidatePath("/account/wishlist");
    return { success: "Saved to your wishlist." };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "UNAUTHENTICATED") return { error: "Please sign in to save items for later." };
    if (/^This (item|product)/.test(message)) return { error: message };
    return { error: errorMessage(e) };
  }
}
export async function addressAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  let next = "";
  try {
    const user = await requirePermission("order:own");
    const operation = z
      .enum(["create", "update", "delete"])
      .catch("create")
      .parse(form.get("operation"));
    const addressId = form.get("addressId")
      ? objectId.parse(form.get("addressId"))
      : undefined;
    if (operation === "delete") {
      if (!addressId) throw Error("This address is unavailable.");
      const deleted = await Address.deleteOne({
        _id: addressId,
        customerId: user.id,
      });
      if (!deleted.deletedCount) throw Error("This address is unavailable.");
      revalidatePath("/account/addresses");
      return { success: "Address removed." };
    }
    const data = z
      .object({
        name: z.string().trim().min(2).max(80),
        phone: z.string().regex(/^[6-9]\d{9}$/),
        line: z.string().trim().min(8).max(250),
        pin: z.string().regex(/^\d{6}$/),
        instructions: z.string().max(300),
        isDefault: z.boolean().optional(),
      })
      .parse({ ...Object.fromEntries(form), isDefault: form.get("isDefault") === "on" });
    // the form asks for a PIN code only (a dropdown of the ones we deliver to); the PIN says which area,
    // since each PIN belongs to one area (pinCodeAction and serviceAreaAction keep it that way)
    const area = await ServiceArea.findOne({ enabled: true, pincodes: data.pin });
    if (!area) throw Error("This PIN code isn’t on our delivery list yet. Pick one from the list.");
    const fields = { ...data, areaId: area._id };
    if (operation === "update") {
      if (!addressId) throw Error("This address is unavailable.");
      const updated = await Address.updateOne(
        { _id: addressId, customerId: user.id },
        { $set: fields },
        { runValidators: true },
      );
      if (!updated.matchedCount) throw Error("This address is unavailable.");
      if (data.isDefault)
        await Address.updateMany(
          { customerId: user.id, _id: { $ne: addressId } },
          { $set: { isDefault: false } },
        );
    } else {
      if (data.isDefault)
        await Address.updateMany(
          { customerId: user.id },
          { $set: { isDefault: false } },
        );
      await Address.create({ ...fields, customerId: user.id });
    }
    revalidatePath("/account/addresses");
    // "Also use this number to sign in": only offered to accounts without a sign-in number
    if (operation === "create" && form.get("useForSignIn") === "on" && !user.phone) {
      const sent = await sendClaimCode(user.id, data.phone);
      if ("error" in sent)
        return { success: "Address saved.", error: `We couldn’t use this number to sign in: ${sent.error}` };
      next = "/account/addresses?verify=1";
    } else if (operation === "create" && form.get("then") === "/checkout") {
      // added from the checkout popup: straight back to placing the order, for the same person
      revalidatePath("/checkout");
      const forId = String(form.get("for") ?? "");
      next = /^[a-f\d]{24}$/.test(forId) ? `/checkout?for=${forId}` : "/checkout";
    }
    if (!next)
      return {
        success: operation === "update" ? "Address updated." : "Address saved.",
      };
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(next);
}

export async function reorderAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("order:own");
    const result = await reorder(user.id, form.get("orderId"));
    revalidatePath("/", "layout");
    return {
      success: `${result.added} item${result.added === 1 ? "" : "s"} added to your basket${result.skipped ? ` · ${result.skipped} unavailable` : ""}.`,
    };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
export async function checkoutAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  let id = "";
  try {
    const user = await requirePermission("order:own");
    id = await checkout(user.id, {
      addressId: form.get("addressId"),
      idempotencyKey: form.get("idempotencyKey"),
      method: form.get("method"),
      promotionCode: (await cookies()).get("ags_promotion")?.value,
      termsVersion: form.get("termsVersion"),
      forId: form.get("forId") ?? undefined,
      incognito: form.get("incognito") === "on" ? true : undefined,
    });
  } catch (e) {
    return { error: errorMessage(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/account/orders/${id}`);
}
export async function cancelAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("order:own");
    await cancelOrder(user.id, form.get("orderId"));
    revalidatePath(`/account/orders/${form.get("orderId")}`);
    return { success: "Order cancelled. Reserved stock has been released." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
/** Sets a basket line without re-rendering the page: the basket provider already shows the change. */
export async function quickAddAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState & { at?: number }> {
  try {
    const user = await currentUser();
    if (user)
      await setCartLine(user.id, form.get("variantId"), form.get("quantity"));
    else {
      const { setGuestCartLine } = await import("./guest-cart");
      await setGuestCartLine(form.get("variantId"), form.get("quantity"));
    }
    // the server's clock once it is saved: a page rendered from an older read of the basket loses to it
    return { success: "Basket updated.", at: Date.now() };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
