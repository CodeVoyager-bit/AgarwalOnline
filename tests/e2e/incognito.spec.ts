// An incognito order, at desktop and phone width: ticked at checkout, kept in the shopper's views while
// it is open (with a note saying when it will leave), gone from them once it has ended and 3 hours have
// passed, and still there for staff, marked so the bag stays plain.
import { test, expect, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User, Category, Product, ProductVariant, InventoryItem, ServiceArea } from "../../src/lib/db/models";
import { Address, Order } from "../../src/lib/commerce/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const PASSWORD = "Local-test-password-123";
const SHOPPER = { name: "Incognito Shopper", email: "incognito-shopper@e2e.test", phone: "9000000181" };
const OWNER = { name: "Incognito Owner", email: "incognito-owner@e2e.test", phone: "9000000182" };
const out = process.env.SHOT_DIR;

test.describe.configure({ mode: "serial" });

async function shot(page: Page, name: string) {
  if (!out) return;
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${out}/${test.info().project.name}_incognito-${name}.png`, fullPage: true });
}
async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
}

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const area = await ServiceArea.create({ key: "nagothane", name: "Nagothane", pincodes: ["999999"], enabled: true, feePaise: 3000 });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const shopper = await User.create({ ...SHOPPER, roles: ["customer"], emailVerified: true, passwordHash });
  await User.create({ ...OWNER, roles: ["customer", "super-admin"], emailVerified: true, passwordHash });
  await Address.create({
    customerId: shopper._id, name: SHOPPER.name, phone: SHOPPER.phone, line: "Fictional House 9, Test Street",
    pin: "999999", areaId: area._id, isDefault: true,
  });
  const category = await Category.create({ slug: "stationery", name: { en: "Stationery", mr: "स्टेशनरी" } });
  const product = await Product.create({
    slug: "fictional-gel-pen", name: { en: "Fictional Gel Pen", mr: "प्रात्यक्षिक जेल पेन" },
    description: { en: "Fictional test pen", mr: "प्रात्यक्षिक पेन" }, brand: "TEST BRAND",
    categoryId: category._id, categorySlug: "stationery", status: "published",
  });
  const variant = await ProductVariant.create({
    productId: product._id, sku: "E2E-INCOG", label: "Pack of 10", unit: "piece", packQuantity: 10,
    pricePaise: 10900, mrpPaise: 12000, maxQuantity: 10,
  });
  await InventoryItem.create({ variantId: variant._id, onHand: 40 });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("a shopper ticks Incognito order at checkout; it shows while open and leaves their history once it has ended", async ({ page }) => {
  test.slow();
  await signIn(page, SHOPPER.email);
  await page.goto("/products/fictional-gel-pen");
  await page.getByRole("button", { name: "Add to basket" }).click();
  await expect(page.locator("main").getByText("1 in basket")).toBeVisible();
  await expect(page.locator("main .product-quantity").first()).toHaveAttribute("aria-busy", "false");

  await page.goto("/checkout");
  const incognito = page.getByRole("checkbox", { name: /Incognito order/ });
  await expect(incognito).not.toBeChecked();
  // easy to tap on a phone, and the page does not grow sideways
  const box = await page.locator(".incognito-choice").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await incognito.scrollIntoViewIfNeeded();
  await shot(page, "checkout");
  await incognito.check();
  await page.getByRole("checkbox", { name: /I confirm this order/ }).check();
  await page.getByRole("button", { name: "Confirm Cash on Delivery order" }).click();

  await expect(page).toHaveURL(/\/account\/orders\/[a-f\d]{24}$/);
  const id = page.url().split("/").pop()!;
  const note = page.getByRole("note").filter({ hasText: "Incognito order." });
  await expect(note).toContainText("3 hours after it is delivered or cancelled");
  await shot(page, "order-open");
  expect((await Order.findById(id))?.incognito).toBe(true);

  // open: it is in the list, and the bell has nothing about it
  await page.goto("/account/orders");
  await expect(page.locator(`a[href="/account/orders/${id}"]`).first()).toBeVisible();
  await page.goto("/account/notifications");
  await expect(page.getByText("Order placed")).toHaveCount(0);

  // it ends: delivered, saved as the shop does; three hours pass
  const order = await Order.findById(id);
  order!.set({ deliveryStatus: "delivered" });
  await order!.save();
  expect(order!.hiddenAt).toBeInstanceOf(Date);
  await page.goto(`/account/orders/${id}`);
  await expect(page.getByRole("note").filter({ hasText: "It leaves your order history on" })).toBeVisible();
  await Order.updateOne({ _id: id }, { $set: { hiddenAt: new Date(Date.now() - 60_000) } });

  await page.goto("/account/orders");
  await expect(page.locator(`a[href="/account/orders/${id}"]`)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();
  // the page streams behind a loading skeleton, so its "not found" arrives with a 200: what matters is what it shows
  await page.goto(`/account/orders/${id}`);
  await expect(page.getByRole("heading", { name: /not found|couldn.t find|doesn.t exist/i }).first()).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: "Incognito order." })).toHaveCount(0);
  await page.goto("/account");
  await expect(page.locator(`a[href="/account/orders/${id}"]`)).toHaveCount(0);
  // the shop's record is untouched
  expect(await Order.countDocuments({ _id: id })).toBe(1);
});

test("staff still see the order, marked so the bag stays plain", async ({ page }) => {
  const order = await Order.findOne({ incognito: true });
  expect(order).not.toBeNull();
  await signIn(page, OWNER.email);
  await page.goto(`/admin/orders/${order!._id}`);
  await expect(page.getByRole("note").filter({ hasText: "Incognito order." })).toContainText("plain bag");
  await shot(page, "staff-order");
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: order!.number })).toBeVisible();
  await expect(page.locator("tr, li, .data-row").filter({ hasText: order!.number }).first()).toContainText("Incognito");
});
