"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isAllowedOrigin } from "../auth/origin";
import { rateLimit } from "../auth/rate-limit";
import type { MutationState } from "../commerce/actions";
import { getEnv } from "../env";
import { storeEvidence } from "../evidence/service";
import { askForShop, inviteByCode, takeInvitation } from "./invites";
import { agreeOrder, cancelOrder, sendOrder } from "./orders";
import { completeAccount, numberFor, proveNumber, sendNumberCode, stillNeeded } from "./register";
import { Plain, sayWhy } from "./staff";
import { wholesaleViewer } from "./viewer";

/* What the shops' own pages call. Every one asks again who this is and what they may do. */
async function here() {
  if (!isAllowedOrigin((await headers()).get("origin"), getEnv().APP_ORIGIN)) throw new Plain("Open the page again and try once more.");
  return wholesaleViewer();
}
async function buyer() {
  const viewer = await here();
  if (!viewer.user) throw Error("UNAUTHENTICATED");
  if (!viewer.buys || !viewer.shop) throw new Plain("Your shop can’t order right now. Please call us.");
  return { ...viewer, user: viewer.user, shop: viewer.shop };
}
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const inviteCodeOf = (form: FormData) => (/^[A-Za-z0-9_-]{24}$/.test(text(form, "invite")) ? text(form, "invite") : undefined);

export type RegisterState = { error?: string; sent?: { phone?: string; last4: string; needsName: boolean; needsPassword: boolean; again?: boolean } };
/** Step 1: the code. A number an invitation was made for is never sent to the page, only its last four digits. */
export async function sendRegisterCodeAction(state: RegisterState, form: FormData): Promise<RegisterState> {
  try {
    const viewer = await here();
    const asked = { inviteCode: inviteCodeOf(form), phone: text(form, "phone") || undefined, viewer };
    const { phone, needsName, needsPassword } = await sendNumberCode(asked);
    return { sent: { phone: asked.phone ? phone : undefined, last4: phone.slice(-4), needsName, needsPassword, again: Boolean(state.sent) } };
  } catch (error) {
    // a new code that couldn't be sent must not throw away the one already on their phone
    return { sent: state.sent && { ...state.sent, again: false }, error: sayWhy(error) };
  }
}
const codeField = z.string().regex(/^\d{6}$/, "Enter the 6-digit code.");
const nameField = z.string().trim().min(2, "Enter your name.").max(80);
const passwordField = z.string().min(8, "Choose a password of at least 8 characters.").max(128);
const shopField = z.string().trim().min(2, "Enter your shop’s name.").max(80);
/** Step 2: the code and the rest, together. For an invitation this is also the last tap. */
export async function registerAction(_state: RegisterState, form: FormData): Promise<RegisterState> {
  const inviteCode = inviteCodeOf(form);
  try {
    const viewer = await here();
    const phone = await numberFor({ inviteCode, phone: text(form, "phone") || undefined, viewer });
    const needs = await stillNeeded(phone, viewer.user);
    // every field before the code: a code works once
    const code = codeField.parse(text(form, "code"));
    const name = needs.needsName ? nameField.parse(text(form, "name")) : undefined;
    const password = needs.needsPassword ? passwordField.parse(String(form.get("password") ?? "")) : undefined;
    const invite = inviteCode ? await inviteByCode(inviteCode) : null;
    const shopName = invite && !invite.shopId ? shopField.parse(text(form, "shopName")) : undefined;
    const id = await proveNumber(viewer.user, phone, code);
    await completeAccount(id, { name, password }, needs);
    if (inviteCode) await takeInvitation(id, { code: inviteCode, shopName });
  } catch (error) {
    return { error: sayWhy(error) };
  }
  revalidatePath("/wholesale", "layout");
  redirect(inviteCode ? "/" : "/join");
}
/** Already signed in with a number that was checked: no code, only the shop's name. */
export async function takeInvitationAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const { user } = await here();
    if (!user) throw Error("UNAUTHENTICATED");
    const code = inviteCodeOf(form);
    const invite = code ? await inviteByCode(code) : null;
    if (!code || !invite) throw new Plain("This invitation has been used or has ended. Ask us for your own.");
    if (!invite.ready) throw new Plain("We are opening soon. Keep this link, it will work then.");
    await takeInvitation(user.id, { code, shopName: invite.shopId ? undefined : text(form, "shopName") });
  } catch (error) {
    return { error: sayWhy(error) };
  }
  revalidatePath("/wholesale", "layout");
  redirect("/");
}
/** Asking without an invitation, with a GSTIN or a photo of the shop. */
export async function askForShopAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const { user } = await here();
    if (!user) throw Error("UNAUTHENTICATED");
    await rateLimit(`wholesale-ask:${user.id}`, 10);
    const { photoFile, ...fields } = Object.fromEntries(form);
    // a photo sent with something still wrong in the form goes away by itself after a few days
    const hasPhoto = photoFile instanceof File && photoFile.size > 0;
    const photoId = hasPhoto ? String((await storeEvidence(user.id, { file: photoFile, purpose: "wholesale-shop" }))._id) : undefined;
    await askForShop(user.id, { ...fields, photoId });
  } catch (error) {
    return { error: sayWhy(error) };
  }
  revalidatePath("/wholesale", "layout");
  redirect("/");
}

/** The photo of a paper list. */
export async function listPhotoAction(form: FormData): Promise<{ photo?: { id: string; url: string }; error?: string }> {
  try {
    const { user } = await buyer();
    await rateLimit(`wholesale-photo:${user.id}`, 15);
    const saved = await storeEvidence(user.id, { file: form.get("file") as File, purpose: "wholesale-order" });
    return { photo: { id: String(saved._id), url: String(saved.url) } };
  } catch (error) {
    return { error: sayWhy(error) };
  }
}
export async function sendOrderAction(input: unknown): Promise<{ id?: string; error?: string }> {
  try {
    const { user, shop, mode } = await buyer();
    await rateLimit(`wholesale-order:${user.id}`, 30);
    const order = await sendOrder(user.id, shop, mode, input);
    revalidatePath("/wholesale", "layout");
    revalidatePath("/admin/wholesale", "layout");
    return { id: order.id };
  } catch (error) {
    return { error: sayWhy(error) };
  }
}
async function step(work: (by: { userId: string; shopId: string }) => Promise<string>): Promise<MutationState> {
  try {
    const { user, shop } = await buyer();
    const success = await work({ userId: user.id, shopId: shop.id });
    revalidatePath("/wholesale", "layout");
    revalidatePath("/admin/wholesale", "layout");
    return { success };
  } catch (error) {
    return { error: sayWhy(error) };
  }
}
export const shopAgreesAction = async (_state: MutationState, form: FormData) => step(async (by) => `Thank you. We are packing order ${await agreeOrder(by, Object.fromEntries(form))}.`);
export const shopCancelsAction = async (_state: MutationState, form: FormData) => step(async (by) => `Order ${await cancelOrder(by, Object.fromEntries(form))} is cancelled.`);
