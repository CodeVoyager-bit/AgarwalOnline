import { isSiteHost, siteOrigin, siteRewrites } from "../sites";

/**
 * Where the Tally portal lives: tally.<the shop's own domain>, so an accountant sees Tally and nothing else.
 * The same app serves it: next.config sends that address to the pages in src/app/tally. What all our addresses
 * have in common is in lib/sites.ts.
 */
export const tallyOrigin = (appOrigin: string) => siteOrigin("tally", appOrigin);
export const isTallyHost = (host?: string | null) => isSiteHost("tally", host);

/** next.config's rewrites. The portal shares only signing in and the policies with the shop. */
export const tallyRewrites = () => siteRewrites("tally", "/tally", ["p/", "login$", "forbidden$"]);
