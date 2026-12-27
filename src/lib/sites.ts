/**
 * Our other addresses beside the shop's own: tally.<our domain> for the accountant, wholesaler.<our domain>
 * for shops that buy wholesale. The same app serves them all, with one login (src/proxy.ts). Plain functions,
 * so next.config, the server and the tests share them.
 */
export const SITES = ["tally", "wholesaler"] as const;
export type Site = (typeof SITES)[number];

/** The login cookie, the same on every address. Better Auth puts __Secure- in front of it on https. */
export const LOGIN_COOKIE = "ags_login";
/** Its name until January 2027, when each address had a login of its own. */
export const OLD_LOGIN_COOKIE = "ags_session";

const LOOPBACK = ["localhost", "127.0.0.1"];
const bareHost = (appOrigin: string) => new URL(appOrigin).hostname.replace(/^www\./, "");

/** https://agarwalonline.in → https://tally.agarwalonline.in; on this computer, http://tally.localhost:3000. */
export function siteOrigin(site: Site, appOrigin: string) {
  const url = new URL(appOrigin);
  const host = bareHost(appOrigin);
  url.hostname = `${site}.${LOOPBACK.includes(host) ? "localhost" : host}`;
  return url.origin;
}

/** Whether a Host header is that address. */
export const isSiteHost = (site: Site, host?: string | null) => Boolean(host?.toLowerCase().startsWith(`${site}.`));

/** The domain the login cookie is sent to. None on this computer: names under localhost can't share a cookie. */
export function loginDomain(appOrigin: string) {
  const host = bareHost(appOrigin);
  return /\.[a-z]+$/.test(host) ? host : undefined;
}

/**
 * next.config's rewrites: a clean address on that host, served by the pages in `folder`. `shared` are the
 * paths it takes from the shop as they are (patterns, matched from the start of the path).
 */
export function siteRewrites(site: Site, folder: string, shared: string[]) {
  const host = `${site}\\..+`;
  const same = [`${folder.slice(1)}(?:/|$)`, ...shared, "api/", "_next/", "media/", "icons/", ".*\\.[a-z0-9]{2,12}$"].join("|");
  // The header as well as the host: after a form is saved Next fetches the next page from itself, and that
  // request says "localhost" as its host while the visitor's own is only in x-forwarded-host.
  return [
    [{ type: "host" as const, value: host }],
    [{ type: "header" as const, key: "x-forwarded-host", value: host }],
  ].flatMap((has) => [
    { source: "/", has, destination: folder },
    { source: `/:path((?!${same}).+)`, has, destination: `${folder}/:path` },
  ]);
}
