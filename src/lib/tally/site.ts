/**
 * Where the Tally portal lives: tally.<the shop's own domain>, so an accountant sees Tally and nothing else.
 * The same app serves both addresses; next.config sends this one to the pages in src/app/tally. Plain
 * functions, so the config, the server and the tests share them.
 */
const NAME = "tally";
const LOOPBACK = ["localhost", "127.0.0.1"];

/** https://agarwalonline.in → https://tally.agarwalonline.in; on this computer, http://tally.localhost:3000. */
export function tallyOrigin(appOrigin: string) {
  const url = new URL(appOrigin);
  url.hostname = `${NAME}.${LOOPBACK.includes(url.hostname) ? "localhost" : url.hostname.replace(/^www\./, "")}`;
  return url.origin;
}

export const isTallyHost = (host?: string | null) => Boolean(host?.toLowerCase().startsWith(`${NAME}.`));

/** Paths this address shares with the shop: signing in, the policies, the server's own endpoints and files. */
const SHARED = ["tally(?:/|$)", "p/", "login$", "forbidden$", "api/", "_next/", "media/", "icons/", ".*\\.[a-z0-9]{2,12}$"];

/** next.config's rewrites: /names on the Tally address is the page in src/app/tally/names. */
export function tallyRewrites() {
  const host = `${NAME}\\..+`;
  // The header as well as the host: after a form is saved Next fetches the next page from itself, and that
  // request says "localhost" as its host while the visitor's own is only in x-forwarded-host.
  return [
    [{ type: "host" as const, value: host }],
    [{ type: "header" as const, key: "x-forwarded-host", value: host }],
  ].flatMap((has) => [
    { source: "/", has, destination: "/tally" },
    { source: `/:path((?!${SHARED.join("|")}).+)`, has, destination: "/tally/:path" },
  ]);
}
