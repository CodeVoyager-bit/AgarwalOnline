import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_COOKIE, OLD_LOGIN_COOKIE, loginDomain } from "./lib/sites";

const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * Keeps people signed in, on all our addresses. It never decides who is signed in: that is still the page's
 * job (currentUser in src/lib/auth/session.ts). It does two things with the login cookie:
 *
 * 1. Opening a page sends the same cookie back for another 30 days. Better Auth renews the login in the
 *    database, but a page can't set a cookie, so without this the phone forgets it 30 days after sign-in
 *    however often they visit.
 * 2. A login from before the addresses shared one (OLD_LOGIN_COOKIE) goes on under the new name, so nobody
 *    is signed out by the change. The name had to change: a shared cookie of the same name sits beside the
 *    old one and loses to it. The old cookie stays, so going back to the previous version keeps people in too.
 *    Remove this part 30 days after it goes live, when the last old cookie has run out.
 */
export function proxy(request: NextRequest) {
  const opensPage = request.method === "GET" && Boolean(request.headers.get("accept")?.includes("text/html"));
  const domain = loginDomain(process.env.APP_ORIGIN ?? request.nextUrl.origin);
  const logins = ["__Secure-", ""].flatMap((prefix) => {
    const current = request.cookies.get(prefix + LOGIN_COOKIE)?.value;
    const login = current ?? request.cookies.get(prefix + OLD_LOGIN_COOKIE)?.value;
    if (login && !current) request.cookies.set(prefix + LOGIN_COOKIE, login);
    return login ? [{ name: prefix + LOGIN_COOKIE, login, secure: prefix !== "" }] : [];
  });
  const response = NextResponse.next({ request: { headers: request.headers } });
  // only when a page is opened: the answer to an older request must not undo a sign-in or sign-out
  if (opensPage)
    for (const { name, login, secure } of logins)
      response.cookies.set(name, login, { domain, path: "/", httpOnly: true, sameSite: "lax", secure, maxAge: THIRTY_DAYS });
  return response;
}

/**
 * Only for someone with a login. Visitors, photos and files go straight on as before: a login cookie must
 * never sit on an answer that is cached for others, and Next cuts a large upload short when it passes through
 * here. Next reads this at build time, so it has to be written out in full.
 */
export const config = {
  matcher: [
    // a page opened by someone signed in
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [
        { type: "cookie", key: "__Secure-ags_login" },
        { type: "header", key: "accept", value: ".*text/html.*" },
      ],
      missing: [{ type: "header", key: "content-type" }],
    },
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [
        { type: "cookie", key: "ags_login" },
        { type: "header", key: "accept", value: ".*text/html.*" },
      ],
      missing: [{ type: "header", key: "content-type" }],
    },
    // a login still under the old name: every page, form and data request, but not an upload to the API
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [{ type: "cookie", key: "__Secure-ags_session" }],
      missing: [{ type: "cookie", key: "__Secure-ags_login" }],
    },
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [{ type: "cookie", key: "ags_session" }],
      missing: [{ type: "cookie", key: "ags_login" }],
    },
    {
      source: "/api/:path*",
      has: [{ type: "cookie", key: "__Secure-ags_session" }],
      missing: [
        { type: "cookie", key: "__Secure-ags_login" },
        { type: "header", key: "content-type" },
      ],
    },
    {
      source: "/api/:path*",
      has: [{ type: "cookie", key: "ags_session" }],
      missing: [
        { type: "cookie", key: "ags_login" },
        { type: "header", key: "content-type" },
      ],
    },
  ],
};
