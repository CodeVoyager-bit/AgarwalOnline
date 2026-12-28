"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser } from "../auth/session";
import type { MutationState } from "../commerce/actions";
import { formWithPaise } from "../display";
import { storeEvidence } from "../evidence/service";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { addPerson, decideShop, removePerson, saveShop, saveShopRate, saveTerms } from "./shops";
import { clearTestData, keepItems } from "./clear";
import { copyItems } from "./copy";
import { deleteItem, raiseShopRates, saveItem, setAvailable } from "./items";
import { addEntry } from "./khata-service";
import { cancelBill, clearWrong, makeReturn, markWrong, billLinkCode } from "./bills";
import { addOrder, agreeOrder, answerOrder, cancelOrder } from "./orders";
import { applySheet, previewSheet, type SheetRow } from "./sheets";
import { cancelInvite, inviteAgain, makeInvite } from "./invites";
import { note, Plain, worker } from "./staff";

/*
 * What the staff pages' forms and buttons call. Who may do each thing is checked again by the service it calls;
 * these only read the form, and turn a problem into words.
 */
const SAYS = /^(Choose a photo|Photographs must|Use a JPG|Image storage|Too many)/;
function say(error: unknown) {
  if (error instanceof z.ZodError) return plainMessage(error);
  if (error instanceof Plain) return error.message;
  const message = error instanceof Error ? error.message : "";
  if (message === "UNAUTHENTICATED") return "Please sign in again to continue.";
  if (message === "FORBIDDEN") return "Your account can’t do this. Ask an owner.";
  if (SAYS.test(message)) return message;
  log("error", "wholesale.unexpected-error", { error });
  return "Unable to save. Please try again.";
}
async function me() {
  const user = await currentUser();
  if (!user) throw Error("UNAUTHENTICATED");
  return user.id;
}
function fresh() {
  revalidatePath("/admin/wholesale", "layout");
  revalidatePath("/wholesale", "layout");
}
async function act(work: (actorId: string) => Promise<string>): Promise<MutationState> {
  try {
    const success = await work(await me());
    fresh();
    return { success };
  } catch (error) {
    return { error: say(error) };
  }
}
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The four quantity and rate boxes of an item's form, the empty ones left out. */
function slabsFromForm(fields: Record<string, unknown>, first: number) {
  const slabs = [];
  for (let index = 0; index < 4; index++) {
    const pricePaise = fields[`slab${index}Paise`] as number | undefined;
    const quantity = String(fields[`slab${index}Quantity`] ?? "").trim();
    if (pricePaise == null && (!quantity || index === 0)) continue;
    slabs.push({ minQuantity: quantity ? Number(quantity) : first, pricePaise: pricePaise ?? NaN });
  }
  return slabs;
}
export async function saveItemAction(_state: MutationState, form: FormData): Promise<MutationState> {
  let to: string | null = null;
  const result = await act(async (actorId) => {
    const id = text(form, "itemId") || null;
    const fields = formWithPaise(form);
    const file = form.get("photoFile");
    const photo = file instanceof File && file.size ? (await storeEvidence(actorId, { file, purpose: "wholesale-item" })).url : text(form, "removePhoto") === "on" ? "" : text(form, "photo");
    const saved = await saveItem(actorId, id, { ...fields, photo, slabs: slabsFromForm(fields, Number(text(form, "step")) || 1) });
    if (saved.raised) to = `/admin/wholesale/items/${id}?raised=${saved.raised.from}-${saved.raised.to}`;
    return [id ? "Saved." : `Added ${text(form, "name")}. Add the next one here.`, saved.warning].filter(Boolean).join(" ");
  });
  if (to && !result.error) redirect(to);
  return result;
}
export const raiseRatesAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => `Raised for ${plural((await raiseShopRates(actorId, Object.fromEntries(form))).shops, "shop")}.`);
export const itemAvailableAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await setAvailable(actorId, Object.fromEntries(form));
    return form.get("available") === "yes" ? "Shops see it as available." : "Shops now see “Not available now”.";
  });
export async function deleteItemAction(_state: MutationState, form: FormData): Promise<MutationState> {
  const result = await act(async (actorId) => {
    await deleteItem(actorId, text(form, "itemId"));
    return "Deleted.";
  });
  if (result.success) redirect("/admin/wholesale/items");
  return result;
}
export const keepItemAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    const itemId = text(form, "itemId");
    return `Kept ${plural(await keepItems(actorId, itemId ? [itemId] : "all"), "item")}. Clearing test data won’t touch ${itemId ? "it" : "them"}.`;
  });
export async function copyItemsAction(input: { packIds: string[]; lessPercent: number | null }): Promise<MutationState> {
  return act(async (actorId) => {
    const { copied, skipped } = await copyItems(actorId, input);
    return `Copied ${plural(copied, "item")}.${skipped ? ` ${skipped} were in the list already.` : ""}`;
  });
}
export async function previewSheetAction(input: { kind: string; text: string }): Promise<{ rows?: SheetRow[]; error?: string }> {
  try {
    return { rows: await previewSheet(await me(), input) };
  } catch (error) {
    return { error: say(error) };
  }
}
export async function applySheetAction(input: { kind: string; text: string }): Promise<MutationState> {
  return act(async (actorId) => `Saved ${plural(await applySheet(actorId, input), "row")}.`);
}
export const clearTestAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => `Cleared ${plural((await clearTestData(actorId, { word: form.get("word"), total: Number(form.get("total")) })).total, "test record")}.`);

/* shops */
export async function saveShopAction(_state: MutationState, form: FormData): Promise<MutationState> {
  let made: string | null = null;
  const result = await act(async (actorId) => {
    const id = text(form, "shopId") || null;
    const saved = await saveShop(actorId, id, Object.fromEntries(form));
    if (!id && !saved.warning) made = saved.id;
    return [id ? "Saved." : "Added.", saved.warning].filter(Boolean).join(" ");
  });
  if (made) redirect(`/admin/wholesale/shops/${made}`);
  return result;
}
export const decideShopAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    const { name } = await decideShop(actorId, Object.fromEntries(form));
    return { approve: `${name} is approved.`, decline: `${name} is declined. They see your reason.`, pause: `${name} is paused.`, resume: `${name} can buy again.` }[text(form, "decision")] ?? "Saved.";
  });
export const saveTermsAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await saveTerms(actorId, { ...formWithPaise(form), creditLimitPaise: formWithPaise(form).creditLimitPaise ?? 0 });
    return "Saved.";
  });
export const saveShopRateAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    const fields = formWithPaise(form);
    await saveShopRate(actorId, fields);
    return fields.ratePaise == null ? "Removed. They get the normal rate again." : "Saved for this shop.";
  });
export const addPersonAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => `${(await addPerson(actorId, Object.fromEntries(form))).name} can buy for this shop now.`);
export const removePersonAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await removePerson(actorId, Object.fromEntries(form));
    return "Removed. Their Agarwal Online account stays.";
  });
export const addEntryAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    const fields = formWithPaise(form);
    const { owedPaise, name } = await addEntry(actorId, { ...fields, days: fields.days || undefined, method: fields.method || undefined });
    const { formatPrice } = await import("../display");
    return owedPaise > 0 ? `Saved. ${name} owes ${formatPrice(owedPaise)} now.` : owedPaise < 0 ? `Saved. ${name} has ${formatPrice(-owedPaise)} in advance.` : `Saved. ${name}’s khata is clear.`;
  });

/* invitations */
export async function makeInviteAction(_state: MutationState, form: FormData): Promise<MutationState> {
  let made: string | null = null;
  const result = await act(async (actorId) => {
    made = (await makeInvite(actorId, { phone: form.get("phone"), note: form.get("note"), shopId: form.get("shopId") || undefined })).id;
    return "The invitation is ready.";
  });
  if (made) redirect(`/admin/wholesale/shops/invite?made=${made}`);
  return result;
}
export const inviteAgainAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await inviteAgain(actorId, text(form, "inviteId"));
    return "It works for 30 more days. Send the link again.";
  });
export const cancelInviteAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await cancelInvite(actorId, text(form, "inviteId"));
    return "Cancelled. The link doesn’t open any more.";
  });

/* bills */
export async function makeReturnAction(_state: MutationState, form: FormData): Promise<MutationState> {
  let to: string | null = null;
  const result = await act(async (actorId) => {
    const lines = [...form].flatMap(([key, value]) => (key.startsWith("back-") && String(value).trim() ? [{ lineId: key.slice(5), quantity: Number(value) }] : []));
    const paper = await makeReturn(actorId, { requestId: text(form, "requestId"), billId: text(form, "billId"), lines, back: form.get("back"), note: form.get("note") });
    to = `/admin/wholesale/bills/${paper.id}`;
    return "Saved.";
  });
  if (to) redirect(to);
  return result;
}
export const markWrongAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => `${(await markWrong(actorId, Object.fromEntries(form))).number} is marked. An owner will look at it.`);
export const cancelBillAction = async (_state: MutationState, form: FormData) => act(async (actorId) => `${(await cancelBill(actorId, Object.fromEntries(form))).number} is cancelled.`);
export const clearWrongAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await clearWrong(actorId, text(form, "billId"));
    return "The mark is off. The bill stands.";
  });
/** Turns the WhatsApp link that was sent off and makes a new one. */
export const resetBillLinkAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => {
    await worker(actorId, "wholesale:bill");
    await billLinkCode(text(form, "billId"), true);
    await note(actorId, "bill.link-reset", text(form, "billId"), {});
    return "The old link no longer opens. Send the new one.";
  });

/* orders */
export async function answerOrderAction(input: unknown): Promise<MutationState> {
  return act(async (actorId) => {
    const order = await answerOrder(actorId, input);
    return order.status === "cancelled"
      ? "Answered. Nothing was available, so the order is closed and the shop knows."
      : order.status === "answered"
        ? "Answered. It waits for the shop’s OK: something costs more, was added, or they asked to be called first."
        : "Answered. It’s ready to pack and bill.";
  });
}
export async function addOrderAction(input: unknown): Promise<MutationState & { id?: string }> {
  let id: string | undefined;
  const result = await act(async (actorId) => {
    const order = await addOrder(actorId, input);
    id = order.id;
    return `Order ${order.number} added.`;
  });
  return { ...result, id };
}
export const agreeOrderAction = async (_state: MutationState, form: FormData) =>
  act(async (actorId) => `Order ${await agreeOrder({ userId: actorId }, Object.fromEntries(form))} can be packed and billed.`);
export const cancelOrderAction = async (_state: MutationState, form: FormData) => act(async (actorId) => `Order ${await cancelOrder({ userId: actorId }, Object.fromEntries(form))} is cancelled.`);
