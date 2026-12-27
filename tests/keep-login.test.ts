import { afterEach, describe, expect, it, vi } from "vitest";
import { getCookies } from "better-auth/cookies";
import { unstable_doesMiddlewareMatch as runsOn } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { config, proxy } from "../src/proxy";
import { getAuth } from "../src/lib/auth/better-auth";

const PAGE = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
const SIGNED_IN = { ags_login: "token.signature" };
/** Signed in before our addresses shared one login. */
const BEFORE = { ags_session: "token.signature" };
const runs = (url: string, headers: Record<string, string> = PAGE, cookies: Record<string, string> = SIGNED_IN) =>
  runsOn({ config, url, headers, cookies, nextConfig: {} });

afterEach(() => vi.unstubAllEnvs());

describe("staying signed in", () => {
  it("runs when a signed-in person opens a page", () => {
    for (const page of ["/", "/account/orders/66f0c0ffee", "/catalog?q=pen", "/products/cello-pen", "/admin"])
      expect(runs(page), page).toBe(true);
    expect(runs("/", PAGE, { "__Secure-ags_login": "token.signature" })).toBe(true);
  });

  it("leaves visitors, files, data requests and anything sent to the shop alone", () => {
    expect(runs("/", PAGE, {})).toBe(false);
    expect(runs("/", PAGE, { ags_guest: "basket" })).toBe(false);
    // cached for everyone: a login cookie here could reach someone else
    for (const file of ["/media/abc", "/api/catalog/all", "/api/auth/callback/google", "/_next/static/a.js", "/sw.js", "/llms.txt", "/sitemap.xml", "/icons/icon-192.png"])
      expect(runs(file), file).toBe(false);
    // the page data Next fetches while browsing, and prefetches
    expect(runs("/account", { accept: "*/*" })).toBe(false);
    // forms and photo uploads
    expect(runs("/account", { ...PAGE, "content-type": "multipart/form-data; boundary=x" })).toBe(false);
  });

  it.each([
    ["http://127.0.0.1:3000", "ags_login"],
    ["https://agarwalonline.in", "__Secure-ags_login"],
  ])("on %s sends the cookie back exactly as signing in made it", (origin, name) => {
    vi.stubEnv("MONGODB_URI", "mongodb://127.0.0.1:1/ags_test_never_opened");
    vi.stubEnv("AUTH_SECRET", "test-secret-".repeat(4));
    vi.stubEnv("APP_ORIGIN", origin);
    const { options } = getAuth();
    const made = getCookies(options).sessionToken;
    expect(made.name).toBe(name);

    const value = "abc.a+b/c==";
    const page = new NextRequest(`${origin}/account`, { headers: { ...PAGE, cookie: `${name}=${encodeURIComponent(value)}; other=1` } });
    const sent = proxy(page).cookies.getAll();
    expect(sent).toHaveLength(1);
    // Next leaves out what is switched off, and adds the end date it works out from maxAge
    expect({ secure: false, ...sent[0] }).toEqual({
      ...made.attributes,
      name,
      value,
      maxAge: options.session.expiresIn,
      expires: expect.any(Date),
    });
  });

  it("carries a login from the old cookie over, for pages, forms and data requests, but never an upload", () => {
    for (const page of ["/", "/account", "/api/orders/1/bill"]) expect(runs(page, PAGE, BEFORE), page).toBe(true);
    expect(runs("/account", { accept: "*/*" }, BEFORE)).toBe(true);
    expect(runs("/account", { accept: "*/*", "content-type": "multipart/form-data; boundary=x" }, BEFORE)).toBe(true);
    expect(runs("/api/uploads/video", { accept: "*/*", "content-type": "multipart/form-data; boundary=x" }, BEFORE)).toBe(false);
    for (const file of ["/media/abc", "/_next/static/a.js", "/sw.js"]) expect(runs(file, PAGE, BEFORE), file).toBe(false);

    const form = proxy(new NextRequest("http://127.0.0.1:3000/account", { method: "POST", headers: { cookie: "ags_session=a.b" } }));
    // the page behind it sees the new name; the browser's cookies are left to the form's own answer
    expect(form.headers.get("x-middleware-request-cookie")).toContain("ags_login=a.b");
    expect(form.cookies.getAll()).toEqual([]);
    // once there is a new login, the old one no longer counts
    const both = proxy(new NextRequest("http://127.0.0.1:3000/", { headers: { ...PAGE, cookie: "ags_session=old.x; ags_login=new.y" } }));
    expect(both.cookies.getAll().map(({ name, value }) => [name, value])).toEqual([["ags_login", "new.y"]]);
  });

  it("does nothing to a form sent to a page", () => {
    const post = new NextRequest("http://127.0.0.1:3000/account", { method: "POST", headers: { cookie: "ags_login=a.b" } });
    expect(proxy(post).cookies.getAll()).toEqual([]);
  });
});
