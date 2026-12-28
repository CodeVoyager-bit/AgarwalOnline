import { isSiteHost, siteOrigin, siteRewrites } from "../sites";

/**
 * Where shops buy wholesale: wholesaler.<the shop's own domain>. The same app serves it: next.config sends that
 * address to the pages in src/app/wholesale. What all our addresses have in common is in lib/sites.ts.
 */
export const wholesaleOrigin = (appOrigin: string) => siteOrigin("wholesaler", appOrigin);
export const isWholesaleHost = (host?: string | null) => isSiteHost("wholesaler", host);

/** Pages of the wholesale address someone can be sent back to after signing in there, or null. */
export const wholesaleReturn = (value: unknown) =>
  typeof value === "string" && /^\/(?:items|order|orders|khata|join|orders\/[a-f\d]{24}|bills\/[a-f\d]{24}|invite\/[A-Za-z0-9_-]{24})$/.test(value) ? value : null;

/** next.config's rewrites. It shares signing in, the policies and the bill links with the shop. */
export const wholesaleRewrites = () => siteRewrites("wholesaler", "/wholesale", ["p/", "login$", "signup$", "auth/", "forbidden$"]);
