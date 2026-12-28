import { test, expect, devices, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../../src/lib/db/models";
import { SystemSetting } from "../../src/lib/commerce/models";

/**
 * The installed app has no refresh button and Android keeps it open for days. Coming back to it
 * shows today's menu and page (src/components/fresh-on-return.tsx), without losing anything typed.
 */
const PASSWORD = "Local-test-password-123";
const OWNER = { phone: "9000000061", email: "app-return@e2e.test", name: "Asha Owner", roles: ["super-admin"] };
const wholesale = (mode: string) => SystemSetting.updateOne({ key: "shop-wholesale" }, { $set: { value: { mode } } }, { upsert: true });

test.use({ ...devices["Pixel 7"], actionTimeout: 10_000, navigationTimeout: 20_000 });
test.beforeAll(async () => {
  await mongoose.connect(process.env.E2E_MONGODB_URI!);
  await User.deleteMany({ phone: OWNER.phone });
  await User.create({ ...OWNER, passwordHash: await bcrypt.hash(PASSWORD, 12), phoneVerified: true });
});
test.beforeEach(async ({ page }) => {
  await wholesale("off");
  for (const limits of ["ratelimits", "authRateLimits"]) await mongoose.connection.collection(limits).deleteMany({});
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(OWNER.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
});
test.afterAll(async () => {
  await User.deleteMany({ phone: OWNER.phone });
  await SystemSetting.deleteOne({ key: "shop-wholesale" });
  await mongoose.disconnect();
});

/** Another app in front for some minutes, then back. */
const awayAndBack = (page: Page) =>
  page.evaluate(() => {
    const show = (state: string) => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    show("hidden");
    const now = Date.now;
    Date.now = () => now() + 5 * 60_000;
    show("visible");
  });
/** Marks the page that is open now; gone once a page is loaded afresh. */
const mark = (page: Page) => page.evaluate(() => void ((window as Window & { same?: boolean }).same = true));
const same = (page: Page) => page.evaluate(() => Boolean((window as Window & { same?: boolean }).same));
/** From now on this page's answers come from a newer version of the site. */
const newVersion = (page: Page) =>
  page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (...asked) => {
      const answer = await real(...asked);
      if (!new URL(answer.url || location.href).searchParams.has("_rsc")) return answer;
      const headers = new Headers(answer.headers);
      headers.set("x-nextjs-deployment-id", "newer");
      return Object.defineProperty(new Response(answer.body, { status: answer.status, headers }), "url", { value: answer.url });
    };
  });

test("a menu changed meanwhile is there when the app comes back", async ({ page }) => {
  await page.goto("/admin");
  const more = page.locator(".staff-tabs").getByRole("button", { name: "More" });
  await more.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("link", { name: "Customers" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "New bill" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await wholesale("testing");
  await awayAndBack(page);
  await more.click();
  await expect(sheet.getByRole("link", { name: "New bill" })).toBeVisible();
});

test("a newer version of the site is loaded when the app comes back, unless something is typed", async ({ page }) => {
  await page.goto("/admin/products/new");
  await newVersion(page);
  await mark(page);
  const name = page.locator("input[name=nameEn]");
  await name.fill("Half a na");
  await awayAndBack(page);
  await page.waitForTimeout(1500);
  expect(await same(page)).toBe(true);
  await expect(name).toHaveValue("Half a na");

  await page.goto("/admin");
  await newVersion(page);
  await mark(page);
  await awayAndBack(page);
  await expect.poll(() => same(page).catch(() => true)).toBe(false);
});

test("no signal when the app comes back: the page stays as it was", async ({ page, context }) => {
  await page.goto("/admin");
  await mark(page);
  await context.setOffline(true);
  await awayAndBack(page);
  await page.waitForTimeout(1500);
  expect(await same(page)).toBe(true);
  await expect(page.locator(".staff-tabs")).toBeVisible();
});
