import { getEnv } from "../env";
import { log } from "../logger";
import { themeOf, type Theme } from "../settings/themes";
import type { EmailLook } from "./templates";

/**
 * What emails wear, read as the website reads it: the owners' colour theme, footer line and shop phone.
 * A read that fails must never stop a login code going out, so it falls back to the shop's own colours.
 */
export async function emailLook(): Promise<EmailLook> {
  const site = getEnv().APP_ORIGIN;
  try {
    // imported here, not at the top: the login setup uses this file, and these reach back into it
    const [{ shopSettings, frontWords }, { taxProfile }] = await Promise.all([import("../settings/shop"), import("../tax/profile")]);
    // the theme is read fresh: the shop cache may serve the old one for minutes after an owner switches
    const [front, shop] = await Promise.all([shopSettings("storefront", true), taxProfile()]);
    // the second argument carries "My own colours" to themeOf versions that take them
    const pick: (id: string, own: typeof front) => Theme = themeOf;
    return { theme: pick(front.theme, front), site, tagline: frontWords(front, "footerTagline", "en"), phone: shop.phone };
  } catch (error) {
    log("warn", "email.look-failed", { error });
    return { theme: themeOf(undefined), site };
  }
}
