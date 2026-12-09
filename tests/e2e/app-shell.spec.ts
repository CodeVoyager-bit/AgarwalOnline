// The app's saved screen (public/shell.html) against the real server: Add goes through /api/cart into
// the guest basket (the cookie the shop's own pages use), the basket page shows it, a reload brings
// the stepper back, and the stock limit is told. Own products, no database reset: other specs share this one.
import { test, expect } from "@playwright/test";
import mongoose from "mongoose";
import { Category, Product, ProductVariant, InventoryItem } from "../../src/lib/db/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const SLUGS = ["shell-test-pen", "shell-test-last-one"];

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await cleanUp();
  const category = (await Category.findOne({ slug: "stationery" })) ?? (await Category.create({ slug: "stationery", name: { en: "Stationery", mr: "स्टेशनरी" } }));
  for (const [slug, name, onHand] of [["shell-test-pen", "Shell Test Pen", 30], ["shell-test-last-one", "Shell Test Last One", 1]] as const) {
    const product = await Product.create({ slug, name: { en: name, mr: name }, description: { en: name, mr: name }, brand: "SHELLTEST", categoryId: category._id, categorySlug: "stationery", status: "published" });
    const variant = await ProductVariant.create({ productId: product._id, sku: slug.toUpperCase(), label: "Single", unit: "piece", packQuantity: 1, pricePaise: 1500, mrpPaise: 2000 });
    await InventoryItem.create({ variantId: variant._id, onHand });
  }
});
async function cleanUp() {
  const products = await Product.find({ slug: { $in: SLUGS } }).select("_id");
  const variants = await ProductVariant.find({ productId: { $in: products.map((p) => p._id) } }).select("_id");
  await InventoryItem.deleteMany({ variantId: { $in: variants.map((v) => v._id) } });
  await ProductVariant.deleteMany({ _id: { $in: variants.map((v) => v._id) } });
  await Product.deleteMany({ slug: { $in: SLUGS } });
}
test.afterAll(async () => {
  await cleanUp();
  await mongoose.disconnect();
});

test("Add on the saved screen puts it in the real basket, and a reload remembers", async ({ page }) => {
  await page.goto("/shell.html");
  await page.getByLabel("Search products").fill("shell test pen");
  const card = page.locator(".card", { hasText: "Shell Test Pen" });
  // the stepper shows at once; wait for the save itself before leaving the page
  const saved = page.waitForResponse((r) => r.url().includes("/api/cart") && r.request().method() === "POST");
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await saved;
  await expect(card.locator(".step span")).toHaveText("1");
  await expect(page.locator("#bar")).toContainText("1 item · ₹15");
  // the shop's own basket page sees the same line
  await page.goto("/cart");
  await expect(page.getByText("Shell Test Pen")).toBeVisible();
  // and the saved screen asks the server for it again
  await page.goto("/shell.html");
  await page.getByLabel("Search products").fill("shell test pen");
  await expect(page.locator(".card", { hasText: "Shell Test Pen" }).locator(".step span")).toHaveText("1");
});

test("the stock limit is told, and nothing past it is saved", async ({ page }) => {
  await page.goto("/shell.html");
  await page.getByLabel("Search products").fill("shell test last");
  const card = page.locator(".card", { hasText: "Shell Test Last One" });
  await card.getByRole("button", { name: "Add", exact: true }).click();
  await expect(card.locator(".step span")).toHaveText("1");
  await card.getByRole("button", { name: "Add one more" }).click();
  await expect(page.locator("#note")).toContainText("all we have");
  await expect(card.locator(".step span")).toHaveText("1");
});
