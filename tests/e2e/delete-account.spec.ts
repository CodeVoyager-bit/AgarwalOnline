// "Delete my account" (/delete-account), the page Google Play's Data safety form links to: readable
// signed out, sign-in brings the shopper back to it, deleting signs them out for good, and a shopper
// with an order on its way is asked to wait.
import { test, expect, type Page } from "@playwright/test";
import mongoose from "mongoose";
import { User } from "../../src/lib/db/models";
import { Order } from "../../src/lib/commerce/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const LEAVER = { phone: "9000000061", email: "leaver@e2e.test", name: "Leaving Customer" };
const WAITER = { phone: "9000000062", email: "waiter@e2e.test", name: "Waiting Customer" };
const PASSWORD = "Local-test-password-123";
const OTP = "246810";
const phones = [LEAVER.phone, WAITER.phone];
let leaverId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await User.deleteMany({ phone: { $in: phones } });
  await mongoose.connection.collection("authRateLimits").deleteMany({});
  const [leaver, waiter] = await User.create([
    { ...LEAVER, roles: ["customer"] },
    { ...WAITER, roles: ["customer"] },
  ]);
  leaverId = String(leaver._id);
  await Order.create({
    customerId: waiter._id,
    number: "AO-E2E-DEL1",
    idempotencyKey: "e2e-delete-account",
    items: [],
    address: { name: WAITER.name, phone: WAITER.phone, line: "1 Station Road", pin: "410208" },
    paymentMethod: "cod",
    orderStatus: "placed",
    deliveryStatus: "out-for-delivery",
  });
});
test.afterAll(async () => {
  await Order.deleteMany({ number: "AO-E2E-DEL1" });
  await User.deleteMany({ phone: { $in: phones } });
  await mongoose.disconnect();
});

async function signInFromDeletePage(page: Page, phone: string) {
  await page.goto("/delete-account");
  await page.getByRole("link", { name: "Sign in to delete your account" }).click();
  // an account with no password yet gets a code, and sets one as it signs in
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Verification code").fill(OTP);
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save password & sign in" }).click();
  // sign-in comes back to the page it started from
  await expect(page).toHaveURL("/delete-account");
}

test("signed out it explains what goes and what stays, and offers sign-in", async ({ page }) => {
  await page.goto("/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Delete your Agarwal Online account");
  await expect(page.getByText("What we delete")).toBeVisible();
  await expect(page.getByText("What we keep, and why")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete my account" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Write to us" })).toBeVisible();
});

test("deleting signs the shopper out and the account is gone", async ({ page }) => {
  await signInFromDeletePage(page, LEAVER.phone);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("button", { name: "Yes, delete my account" }).click();
  await expect(page).toHaveURL("/delete-account?done=1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account is deleted.");
  const left = await User.findById(leaverId).lean<Record<string, unknown>>();
  expect(left).toMatchObject({ name: "Deleted customer", active: false });
  expect(left).not.toHaveProperty("phone");
  expect(left).not.toHaveProperty("email");
  // signed out: the account page sends them to sign in
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  // the number is free to sign up with again
  expect(await User.countDocuments({ phone: LEAVER.phone })).toBe(0);
});

test("an order on its way means waiting, with no button", async ({ page }) => {
  await signInFromDeletePage(page, WAITER.phone);
  await expect(page.locator(".notice")).toContainText("hasn’t been delivered");
  await expect(page.getByRole("button", { name: "Delete my account" })).toHaveCount(0);
});
