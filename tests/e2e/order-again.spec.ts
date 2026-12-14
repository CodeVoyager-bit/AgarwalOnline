// The home page's Order again: a returning customer's last order as one card, and one tap to put it all in the basket.
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { InventoryItem, ProductVariant, User } from "../../src/lib/db/models";
import { Order } from "../../src/lib/commerce/models";
import { OrderFeedback } from "../../src/lib/feedback/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const PASSWORD = "Local-test-password-123";
const out = process.env.SHOT_DIR;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  execFileSync("npx", ["tsx", "scripts/seed.ts", "--demo-accounts"], {
    env: {
      ...process.env,
      MONGODB_URI: uri,
      AUTH_SECRET: "e2e-local-only-secret-repeated-000000000",
      APP_ORIGIN: "http://127.0.0.1:3002",
      SEED_DEMO: "true",
      NODE_ENV: "test",
    },
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  const customer = await User.findOneAndUpdate({ roles: ["customer"] }, { email: "customer@demo.ags.test", passwordHash: await bcrypt.hash(PASSWORD, 12) }, { returnDocument: "after" });
  await Order.updateMany({}, { customerId: customer!._id });
  // the latest order holds five different packs (one of them twice over), so the card shows its lines and "+ more"
  const latest = (await Order.findOne({ customerId: customer!._id, orderStatus: { $ne: "cancelled" } }).sort({ createdAt: -1 }))!;
  const packs = await ProductVariant.find({ active: { $ne: false } }).sort({ sku: 1 }).limit(5);
  await InventoryItem.updateMany({ variantId: { $in: packs.map((pack) => pack._id) } }, { onHand: 50, reserved: 0 });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _id, ...template } = latest.items[0].toObject();
  await Order.updateOne(
    { _id: latest._id },
    { $set: { items: packs.map((pack, index) => ({ ...template, variantId: pack._id, label: pack.label, quantity: index === 0 ? 2 : 1, orderedQuantity: undefined, pricePaise: pack.pricePaise, linePaise: pack.pricePaise * (index === 0 ? 2 : 1) })) } },
  );
  // no "How did we do?" popup over the page
  for (const delivered of await Order.find({ deliveryStatus: "delivered" }).select("number"))
    await OrderFeedback.updateOne({ orderId: delivered._id }, { $setOnInsert: { orderNumber: delivered.number, state: "skipped" } }, { upsert: true });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill("customer@demo.ags.test");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
}

test("a guest has no Order again", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Order again" })).toHaveCount(0);
});

test("the last order is one card; one tap puts it all in the basket, and a second changes nothing", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Order again" }) });
  await expect(section).toBeVisible();
  await expect(section).toContainText("Your last order,");
  const lines = section.locator(".again-lines li");
  expect(await lines.count()).toBeGreaterThan(0);
  await expect(section.locator(".again-sum strong")).toContainText("₹");
  await section.scrollIntoViewIfNeeded();
  // the photos have really arrived
  await expect.poll(() => section.locator(".again-thumb img").evaluateAll((images) => images.every((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect(section.locator(".again-more")).toContainText("more item");
  // the packs in the order: those listed, and those behind "+ N more"
  const inOrder = (await lines.count()) + Number(/(\d+) more/.exec(await section.locator(".again-more").innerText())![1]);
  if (out) await section.screenshot({ path: `${out}/${test.info().project.name}_again-card.png` });

  // the page doesn't scroll sideways, and the button is a full-size tap target
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await section.getByRole("button", { name: "Add all to basket" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await section.getByRole("button", { name: "Add all to basket" }).click();
  await expect(section.getByText("In your basket")).toBeVisible({ timeout: 20_000 });
  await expect(section.getByRole("link", { name: "View basket" })).toHaveAttribute("href", "/cart");
  if (out) await section.screenshot({ path: `${out}/${test.info().project.name}_again-done.png` });

  // the basket holds what the card showed, and still does after a reload (the button doesn't come back)
  await page.reload();
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "Order again" }) }).getByText("In your basket")).toBeVisible();
  await page.goto("/cart");
  await expect(page.locator("main .basket-line")).toHaveCount(inOrder);
});
