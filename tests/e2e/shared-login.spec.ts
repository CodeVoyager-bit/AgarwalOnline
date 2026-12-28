import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../../src/lib/db/models";
import { siteOrigin } from "../../src/lib/sites";

/**
 * One login for all our addresses, in a browser that believes agarwal.test is a real domain:
 * E2E_HOST=agarwal.test npx playwright test tests/e2e/shared-login.spec.ts
 */
const SHOP = process.env.E2E_ORIGIN!;
test.skip(!process.env.E2E_HOST, "needs E2E_HOST=agarwal.test: names under localhost can't share a login");
const WHOLESALE = siteOrigin("wholesaler", SHOP);
const TALLY = siteOrigin("tally", SHOP);

const uri = process.env.E2E_MONGODB_URI!;
const ASHA = { phone: "9000000037", email: "shared-login-asha@e2e.test", name: "Asha Shares" };
const BINA = { phone: "9000000038", email: "shared-login-bina@e2e.test", name: "Bina Shares" };
const phones = [ASHA.phone, BINA.phone];
const PASSWORD = "Local-test-password-123";

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await User.deleteMany({ phone: { $in: phones } });
  for (const name of ["ratelimits", "authRateLimits"]) await mongoose.connection.collection(name).deleteMany({});
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await User.create([ASHA, BINA].map((person) => ({ ...person, roles: ["customer"], passwordHash })));
});
test.afterAll(async () => {
  await User.deleteMany({ phone: { $in: phones } });
  await mongoose.disconnect();
});

async function signIn(page: Page, site: string, person: { email: string }) {
  await page.goto(`${site}/login`);
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(person.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}
/** Asked from the server on that address, with the browser's own cookies. */
async function whoOn(page: Page, site: string) {
  if (site === WHOLESALE) {
    await page.goto(site);
    const menu = page.locator(".ws-header .account-menu");
    await expect(menu.or(page.locator(".ws-signin"))).toBeVisible();
    if (!(await menu.isVisible())) return "nobody";
    const words = (await menu.textContent()) ?? "";
    return [ASHA.name, BINA.name].find((name) => words.includes(name)) ?? "someone";
  }
  await page.goto(`${site}/account`);
  // a visitor is sent on to the sign-in page just after this one opens
  const hello = page.getByRole("heading", { name: /^Hello, / });
  await expect(hello.or(page.getByRole("heading", { name: "Good to see you." }))).toBeVisible();
  return (await hello.isVisible()) ? (await hello.innerText()).replace("Hello, ", "") : "nobody";
}
async function signOut(page: Page, site: string) {
  if (site === WHOLESALE) {
    await page.goto(site);
    await page.locator(".ws-header .account-menu summary").click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.locator(".ws-signin")).toBeVisible();
    return;
  }
  await page.goto(`${site}/account`);
  await page.locator("main").getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(`${site}/`);
}
/** On https, as on the live site, the browser holds it under a stricter name. */
const named = (name: string) => (SHOP.startsWith("https:") ? `__Secure-${name}` : name);
const cookie = async (context: BrowserContext, name: string) => (await context.cookies()).filter((c) => c.name === named(name));
/** The browser as it is before this change goes live: the same login, under the old name, on the shop only. */
async function asBefore(context: BrowserContext) {
  const [now] = await cookie(context, "ags_login");
  await context.clearCookies();
  await context.addCookies([{ name: named("ags_session"), value: now.value, url: SHOP, secure: SHOP.startsWith("https:"), httpOnly: true, sameSite: "Lax", expires: now.expires }]);
}

test("signing in or out on one address counts on all of them", async ({ page, context }) => {
  await signIn(page, SHOP, ASHA);
  for (const site of [SHOP, WHOLESALE]) expect(await whoOn(page, site), site).toBe(ASHA.name);
  // Tally knows who it is and still lets in only people an owner has added
  await page.goto(TALLY);
  await expect(page).toHaveURL(`${TALLY}/forbidden`);
  expect((await cookie(context, "ags_login")).map(({ domain, httpOnly, sameSite, path }) => ({ domain, httpOnly, sameSite, path }))).toEqual([
    { domain: ".agarwal.test", httpOnly: true, sameSite: "Lax", path: "/" },
  ]);
  await signOut(page, WHOLESALE);
  for (const site of [SHOP, WHOLESALE]) expect(await whoOn(page, site), site).toBe("nobody");
  await page.goto(TALLY);
  await expect(page).toHaveURL(`${TALLY}/login`);
  await signIn(page, WHOLESALE, BINA);
  for (const site of [SHOP, WHOLESALE]) expect(await whoOn(page, site), site).toBe(BINA.name);
  await signOut(page, SHOP);
  for (const site of [SHOP, WHOLESALE]) expect(await whoOn(page, site), site).toBe("nobody");
});

test("nobody is signed out by the change, and an old login never comes back", async ({ page, context }) => {
  await signIn(page, SHOP, ASHA);
  await asBefore(context);
  expect(await whoOn(page, SHOP)).toBe(ASHA.name);
  // carried over by that visit, so the other address knows them too
  expect(await whoOn(page, WHOLESALE)).toBe(ASHA.name);
  // someone else signs in on top, then signs out: the first person must not be back
  await signIn(page, SHOP, BINA);
  expect(await whoOn(page, SHOP)).toBe(BINA.name);
  await signOut(page, SHOP);
  expect(await cookie(context, "ags_session")).toEqual([]);
  expect(await whoOn(page, SHOP)).toBe("nobody");
  expect(await whoOn(page, WHOLESALE)).toBe("nobody");
});

test("a button on a page that was open during the change still knows who pressed it", async ({ page, context }) => {
  await signIn(page, SHOP, ASHA);
  await page.goto(`${SHOP}/account`);
  await asBefore(context);
  await page.locator("main").getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(`${SHOP}/`);
  expect(await cookie(context, "ags_session")).toEqual([]);
  expect(await mongoose.connection.collection("authSessions").countDocuments({ userId: (await User.findOne({ phone: ASHA.phone }))!._id })).toBeLessThanOrEqual(1);
  expect(await whoOn(page, SHOP)).toBe("nobody");
});
