import "server-only";
import { headers } from "next/headers";
import { getEnv } from "../env";
import { isWholesaleHost, wholesaleOrigin } from "./site";

/** Whether this visit is on the wholesale address (x-forwarded-host first: see siteRewrites). */
export async function onWholesaleSite() {
  const sent = await headers();
  return isWholesaleHost(sent.get("x-forwarded-host") ?? sent.get("host"));
}
export const wholesaleUrl = (path = "/") => `${wholesaleOrigin(getEnv().APP_ORIGIN)}${path === "/" ? "" : path}`;
