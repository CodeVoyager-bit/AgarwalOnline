import { describe, expect, it } from "vitest";
import { isSiteHost, loginDomain, siteOrigin, siteRewrites } from "../src/lib/sites";

describe("our addresses", () => {
  it("sit under the shop's own domain", () => {
    expect(siteOrigin("tally", "https://agarwalonline.in")).toBe("https://tally.agarwalonline.in");
    expect(siteOrigin("wholesaler", "https://www.agarwalonline.in")).toBe("https://wholesaler.agarwalonline.in");
    expect(siteOrigin("wholesaler", "http://127.0.0.1:3000")).toBe("http://wholesaler.localhost:3000");
    expect(isSiteHost("wholesaler", "Wholesaler.agarwalonline.in")).toBe(true);
    for (const host of ["agarwalonline.in", "tally.agarwalonline.in", "wholesaleragarwalonline.in", null]) expect(isSiteHost("wholesaler", host)).toBe(false);
  });
  it("share the login on a real domain only", () => {
    expect(loginDomain("https://www.agarwalonline.in")).toBe("agarwalonline.in");
    for (const local of ["http://localhost:3000", "http://127.0.0.1:3000", "http://192.168.1.4:3000"]) expect(loginDomain(local)).toBeUndefined();
  });
  it("answer with their own pages, except what they share with the shop", () => {
    const pages = siteRewrites("wholesaler", "/wholesale", ["login$"])[1];
    const pattern = new RegExp(`^${/\/:path\((.+)\)$/.exec(pages.source)![1]}$`);
    for (const own of ["orders/1", "loginx", "wholesalers"]) expect(pattern.test(own), own).toBe(true);
    for (const shared of ["login", "wholesale", "wholesale/orders", "api/health", "media/a", "sw.js"]) expect(pattern.test(shared), shared).toBe(false);
  });
});
