import { NextResponse, type NextRequest } from "next/server";

/** The login cookie of src/lib/auth/better-auth.ts; on https its name has the prefix. */
const LOGIN = ["__Secure-ags_session", "ags_session"];
const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * Opening a page keeps the person signed in for another 30 days. Better Auth renews the login in the
 * database, but a page can't set a cookie, so without this the phone forgets it 30 days after sign-in
 * however often they visit. It only sends the same cookie back with a later end date: whether that login
 * is still good is decided where it always was, by the page (currentUser in src/lib/auth/session.ts).
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  if (request.method !== "GET") return response;
  for (const name of LOGIN) {
    const login = request.cookies.get(name)?.value;
    if (login)
      response.cookies.set(name, login, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: name.startsWith("__Secure-"),
        maxAge: THIRTY_DAYS,
      });
  }
  return response;
}

/**
 * Only a signed-in person opening a page. Everyone else, and every photo, file, data request, form and
 * upload, goes straight on as before: a login cookie must never sit on an answer that is cached for others,
 * and Next cuts a large upload short when it passes through here. Next reads this at build time, so it
 * has to be written out in full.
 */
export const config = {
  matcher: [
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [
        { type: "cookie", key: "__Secure-ags_session" },
        { type: "header", key: "accept", value: ".*text/html.*" },
      ],
      missing: [{ type: "header", key: "content-type" }],
    },
    {
      source: "/((?!api/|media/|_next/|.*\\.[a-z0-9]{2,12}$).*)",
      has: [
        { type: "cookie", key: "ags_session" },
        { type: "header", key: "accept", value: ".*text/html.*" },
      ],
      missing: [{ type: "header", key: "content-type" }],
    },
  ],
};
