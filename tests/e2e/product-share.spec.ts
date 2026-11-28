// Share on a product page, beside Save. On a phone it opens the phone's own share list (stubbed here)
// with the product's name, price and link. On a computer it opens a sheet: WhatsApp with the same
// message, Copy link, and Escape to close. Both buttons stay on the screen, and a signed-in shopper's
// "Save to…" menu, which now has Share to its right, opens inside the screen too.
import { test, expect, type Browser, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { Category, Product, ProductVariant, InventoryItem, User } from "../../src/lib/db/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const out = process.env.SHOT_DIR;
const LINK = "http://127.0.0.1:3002/products/fictional-marker-set";
const PASSWORD = "Local-test-password-123";
const SHOPPER = { name: "Share Shopper", email: "share-shopper@e2e.test", phone: "9000000711" };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const category = await Category.create({ slug: "writing", name: { en: "Writing & Pens", mr: "लेखन" } });
  const product = await Product.create({
    slug: "fictional-marker-set",
    name: { en: "Fictional Marker Set", mr: "प्रात्यक्षिक मार्कर" },
    description: { en: "Four fictional markers for the share test", mr: "प्रात्यक्षिक" },
    brand: "TEST BRAND",
    categoryId: category._id,
    categorySlug: "writing",
    status: "published",
  });
  const variant = await ProductVariant.create({
    productId: product._id,
    sku: "E2E-SHARE-MARKER",
    label: "Pack of 4",
    unit: "piece",
    packQuantity: 4,
    pricePaise: 12000,
    mrpPaise: 14500,
  });
  await InventoryItem.create({ variantId: variant._id, onHand: 20 });
  await User.create({ ...SHOPPER, roles: ["customer"], emailVerified: true, passwordHash: await bcrypt.hash(PASSWORD, 12) });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const phone = () => test.info().project.name === "mobile";
async function shot(page: Page, name: string) {
  if (out) await page.screenshot({ path: `${out}/${test.info().project.name}_share-${name}.png` });
}
/** Save and Share both end inside the screen. */
async function inside(page: Page) {
  const width = page.viewportSize()!.width;
  // a guest's Save is a button; a signed-in shopper's is the summary of the "Save to…" menu
  for (const selector of [".wishlist-control button, .save-menu > summary", ".product-share-button"]) {
    const box = (await page.locator(".product-title-row").locator(selector).first().boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
}

test("on a phone, Share opens the phone's share list with the name, price and link", async ({ page }) => {
  test.skip(!phone(), "the computer has its own test");
  // the phone's share list, stubbed: it records what it was handed
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { __shared: shared });
    Object.defineProperty(navigator, "share", { configurable: true, value: async (data: unknown) => void shared.push(data) });
  });
  await page.goto("/products/fictional-marker-set");
  await inside(page);
  await shot(page, "phone");
  await page.locator(".product-title-row").getByRole("button", { name: "Share", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared))
    .toEqual([{ title: "Fictional Marker Set", text: "Fictional Marker Set, ₹120 at Agarwal Online", url: LINK }]);
  // straight to the phone's list: no sheet of our own on the way
  await expect(page.getByRole("dialog", { name: "Share this product" })).toHaveCount(0);
});

test("on a computer, Share opens a sheet with WhatsApp and Copy link", async ({ page, context }) => {
  test.skip(phone(), "the phone has its own test");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // WhatsApp Web is never really opened
  await context.route("https://wa.me/**", (route) => route.fulfill({ contentType: "text/plain", body: "WhatsApp" }));
  await page.goto("/products/fictional-marker-set");
  await inside(page);
  await page.locator(".product-title-row").getByRole("button", { name: "Share", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Share this product" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Fictional Marker Set");
  await expect(sheet).toContainText("₹120 · Agarwal Online");
  await shot(page, "sheet");

  const [whatsapp] = await Promise.all([
    context.waitForEvent("page"),
    sheet.getByRole("button", { name: "Share on WhatsApp" }).click(),
  ]);
  await expect.poll(() => whatsapp.url()).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(new URL(whatsapp.url()).searchParams.get("text")!)).toBe(`Fictional Marker Set, ₹120 at Agarwal Online ${LINK}`);
  await whatsapp.close();

  await sheet.getByRole("button", { name: "Copy link" }).click();
  await expect(sheet.getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LINK);

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

async function signedIn(browser: Browser, page: Page) {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3002",
    viewport: page.viewportSize()!,
    isMobile: phone(),
    hasTouch: phone(),
    reducedMotion: "reduce",
  });
  const tab = await context.newPage();
  await tab.goto("/login");
  await tab.getByRole("button", { name: "Email", exact: true }).click();
  await tab.getByLabel("Email address").fill(SHOPPER.email);
  await tab.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await tab.getByRole("button", { name: "Sign in with email" }).click();
  await tab.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
  return tab;
}

test("signed in, the Save to… menu opens inside the screen, with Share beside Save", async ({ browser, page }) => {
  const shopper = await signedIn(browser, page);
  await shopper.goto("/products/fictional-marker-set");
  await inside(shopper);
  const row = shopper.locator(".product-title-row");
  await row.getByText("Save", { exact: true }).click();
  const panel = row.locator(".save-menu .popover-panel");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(shopper.viewportSize()!.width);
  await shot(shopper, "save-menu");
  await shopper.context().close();
});
