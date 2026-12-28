import { connectDB } from "../db/connect";
import { shopSettings, valuesFromForm } from "../settings/shop";
import { TESTABLE, WholesaleBill, WholesaleInvite } from "./models";
import type { Mode } from "./words";

/** How long an invitation works. */
export const INVITE_DAYS = 30;
export const inDays = (days: number, from = new Date()) => new Date(from.getTime() + days * 86_400_000);

export async function wholesaleMode(fresh = false) {
  return (await shopSettings("wholesale", fresh)).mode as Mode;
}
/** Wholesale is switched on, for the staff menu and the shop's own links. */
export const wholesaleOn = async () => (await wholesaleMode()) !== "off";
/** What is made now is a test: in Testing, and always for a test shop. */
export const isTest = (mode: Mode, shop?: { test?: boolean | null } | null) => mode === "testing" || Boolean(shop?.test);

/** How many of each kind of test record there are. */
export async function testCounts() {
  await connectDB();
  const kinds = Object.entries(TESTABLE) as [keyof typeof TESTABLE, (typeof TESTABLE)["items"]][];
  return Object.fromEntries(await Promise.all(kinds.map(async ([kind, model]) => [kind, await model.countDocuments({ test: true })]))) as Record<
    keyof typeof TESTABLE,
    number
  >;
}

/**
 * Why the switches can't be saved like this, or null. Test and real bills must never mix, so "In use" waits
 * until the test data is gone, and after the first real bill there is no way back to Testing (a test shop
 * is for that). Off works at any time.
 */
export async function switchProblem(form: FormData) {
  const next = valuesFromForm("wholesale", form).mode as Mode;
  const now = await wholesaleMode(true);
  if (next === now || next === "off") return null;
  await connectDB();
  if (next === "testing") {
    if (await WholesaleBill.exists({ test: { $ne: true } }))
      return "There are real wholesale bills now, so Testing can’t be switched on again. To try something, make a test shop in Shops & khata.";
    return null;
  }
  const left = Object.values(await testCounts()).reduce((sum, count) => sum + count, 0);
  if (left)
    return "Clear the test data first: Wholesale → Bills & day’s total → Clear test data. Items you want to keep can be kept there.";
  return null;
}

/** After the switches are saved: when the site opens to shops, every open invitation gets its full 30 days. */
export async function switched() {
  const { open, mode } = await shopSettings("wholesale", true);
  if (!open || mode !== "live") return;
  await connectDB();
  await WholesaleInvite.updateMany({ open: true, expiresAt: { $lt: inDays(INVITE_DAYS) } }, { $set: { expiresAt: inDays(INVITE_DAYS) } });
}
