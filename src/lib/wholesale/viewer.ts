import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { hasPermission } from "../auth/permissions";
import { currentUser } from "../auth/session";
import { shopSettings } from "../settings/shop";
import { onWholesaleSite, wholesaleUrl } from "./host";
import { shopOf } from "./shops";
import type { Mode } from "./words";

/**
 * Who is looking at the wholesale address, asked by its frame and every page. `buys` is the one thing that shows
 * rates and a khata and takes orders: an approved shop, with a mobile number that was checked by a code, while the
 * site is open to shops. A test shop is let in before the others. Staff see items and normal rates, to check them.
 */
export const wholesaleViewer = cache(async () => {
  const [user, settings] = await Promise.all([currentUser(), shopSettings("wholesale")]);
  const mode = settings.mode as Mode;
  const shop = user && mode !== "off" ? await shopOf(user.id) : null;
  const staff = Boolean(user && mode !== "off" && hasPermission(user.roles, "wholesale:bill"));
  const open = mode === "live" && Boolean(settings.open);
  const letIn = open || (mode !== "off" && Boolean(shop?.test));
  const confirmed = Boolean(user?.phone && user.phoneVerified);
  return { user, shop, staff, mode, open, letIn, confirmed, buys: Boolean(letIn && confirmed && shop?.status === "approved"), phone: String(settings.phone ?? "") };
});
export type WholesaleViewer = Awaited<ReturnType<typeof wholesaleViewer>>;

/** Every page there starts with this: a notification opened on the shop's own address leads to the same page on this one. */
export async function wholesalePage(path: string) {
  if (!(await onWholesaleSite())) redirect(wholesaleUrl(path));
  return wholesaleViewer();
}
/** Pages that are only for a shop that buys: its orders, basket and khata. Everyone else goes to the home page, which says what is missing. */
export async function requireBuyer(path: string) {
  const viewer = await wholesalePage(path);
  if (!viewer.user) redirect(`/login?then=${encodeURIComponent(path)}`);
  if (!viewer.buys || !viewer.shop) redirect("/");
  return { ...viewer, user: viewer.user, shop: viewer.shop };
}
