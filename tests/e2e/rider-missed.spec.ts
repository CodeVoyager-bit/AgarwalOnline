// The rider can't hand a parcel over: they say why and bring it back (it goes back to "Packed, no rider"),
// or keep it and try again later. Also: one tap starts every parcel due today.
import { test, expect, type Browser, type TestInfo } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../../src/lib/db/models";
import { Order } from "../../src/lib/commerce/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const PASSWORD = "Local-test-password-123";
const RIDER = { name: "Missed Rider", email: "missed-rider@e2e.test", phone: "9000000231", roles: ["customer", "delivery"] };
const SHOPPER = { name: "Missed Shopper", email: "missed-shopper@e2e.test", phone: "9000000232", roles: ["customer"] };
const out = process.env.SHOT_DIR;
const ids: Record<string, string> = {};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const [rider, shopper] = await User.create([RIDER, SHOPPER].map((person) => ({ ...person, passwordHash, emailVerified: true })));
  const order = async (number: string, deliveryStatus: string, deliveryDate: string) => {
    const created = await Order.create({
      customerId: shopper._id,
      number,
      idempotencyKey: number,
      items: [{ variantId: new mongoose.Types.ObjectId(), name: "Fictional item", label: "Pack of 5", quantity: 1, pricePaise: 9900, linePaise: 9900 }],
      address: { name: `Customer ${number}`, phone: SHOPPER.phone, line: "Fictional House 9", pin: "999999", areaName: "Nagothane" },
      slotId: new mongoose.Types.ObjectId(),
      deliveryDate,
      deliveryWindow: "As soon as possible",
      subtotalPaise: 9900,
      deliveryPaise: 0,
      totalPaise: 9900,
      paymentMethod: "cod",
      orderStatus: "confirmed",
      fulfilmentStatus: "ready",
      deliveryStatus,
      assignedTo: rider._id,
    });
    ids[number] = String(created._id);
  };
  // two on the road, and two packed and waiting (late, so they are due now)
  await order("MISS-BACK", "out-for-delivery", "2026-01-01");
  await order("MISS-LATER", "out-for-delivery", "2026-01-01");
  await order("MISS-START-1", "assigned", "2026-01-01");
  await order("MISS-START-2", "assigned", "2026-01-01");
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function riderPage(browser: Browser, info: TestInfo) {
  const { baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
  const page = await (await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })).newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(RIDER.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
  return page;
}
const status = async (number: string) => (await Order.findById(ids[number]))!;

test("a customer who isn't home: the parcel comes back to the shop and leaves the rider's list", async ({ browser }, info) => {
  const page = await riderPage(browser, info);
  await page.goto(`/delivery/orders/${ids["MISS-BACK"]}`);
  await page.waitForLoadState("networkidle");
  // "What now?" starts on bringing it back
  await expect(page.getByLabel(/^Bring it back to the shop/)).toBeChecked();
  // "Something else" opens a box for the rider's own words, and only then
  const own = page.getByLabel("What happened, in your words");
  await expect(own).toBeHidden();
  await page.locator(".missed-form").getByLabel("Something else").check();
  await expect(own).toBeVisible();
  await page.locator(".missed-form").getByLabel("Customer not available").check();
  await expect(own).toBeHidden();
  if (out) await page.screenshot({ path: `${out}/${info.project.name}_rider-cant-deliver.png`, fullPage: true });
  await page.getByRole("button", { name: "Save and tell the customer" }).click();
  await expect(page).toHaveURL(/\/delivery\?back=/);
  await expect(page.getByRole("status").filter({ hasText: /MISS-BACK is off your list/ })).toBeVisible();
  if (out) await page.screenshot({ path: `${out}/${info.project.name}_rider-brought-back.png`, fullPage: true });
  await expect(page.locator(".stop-row", { hasText: "MISS-BACK" })).toHaveCount(0);
  const back = await status("MISS-BACK");
  expect([back.deliveryStatus, back.assignedTo]).toEqual(["unassigned", undefined]);
  // the stop is no longer theirs
  await page.goto(`/delivery/orders/${ids["MISS-BACK"]}`);
  await expect(page.getByRole("heading", { name: "We couldn’t find that page." })).toBeVisible();
  await page.context().close();
});

test("try again later keeps the stop; bringing it back afterwards sends it to the shop", async ({ browser }, info) => {
  const page = await riderPage(browser, info);
  await page.goto(`/delivery/orders/${ids["MISS-LATER"]}`);
  await page.waitForLoadState("networkidle");
  await page.locator(".missed-form").getByLabel("Something else").check();
  await page.getByLabel("What happened, in your words").fill("Gate locked, nobody picks up");
  await page.getByLabel(/^Try again later/).check();
  await page.getByRole("button", { name: "Save and tell the customer" }).click();
  await expect(page.getByText(/Missed .*Gate locked, nobody picks up/)).toBeVisible();
  expect((await status("MISS-LATER")).deliveryStatus).toBe("attempted");
  // still on the list, marked for another go
  await page.goto("/delivery");
  await expect(page.locator(".stop-row", { hasText: "MISS-LATER" })).toHaveCount(1);
  await page.goto(`/delivery/orders/${ids["MISS-LATER"]}`);
  await page.getByRole("button", { name: "Bring it back to the shop" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Yes, / }).click();
  await expect(page).toHaveURL(/\/delivery\?back=/);
  expect((await status("MISS-LATER")).deliveryStatus).toBe("unassigned");
  await page.context().close();
});

test("one tap starts every parcel due today", async ({ browser }, info) => {
  const page = await riderPage(browser, info);
  await page.goto("/delivery");
  await page.waitForLoadState("networkidle");
  if (out) await page.screenshot({ path: `${out}/${info.project.name}_rider-home-start-all.png`, fullPage: true });
  await page.getByRole("button", { name: "Start all 2" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Yes, / }).click();
  await expect(page.getByText("2 deliveries on the way")).toBeVisible();
  expect([(await status("MISS-START-1")).deliveryStatus, (await status("MISS-START-2")).deliveryStatus]).toEqual([
    "out-for-delivery",
    "out-for-delivery",
  ]);
  await page.context().close();
});

test("the home page has Stops, Cash and History, the round in Maps, and a way to tell the shop", async ({ browser }, info) => {
  const page = await riderPage(browser, info);
  await page.goto("/delivery");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("navigation", { name: "Your deliveries" }).getByRole("link", { name: /^Stops/ })).toHaveAttribute("aria-current", "page");
  // two parcels on the road: the whole round opens in Google Maps in one tap
  await expect(page.getByRole("link", { name: /Open the round in Maps/ })).toHaveAttribute("href", /google\.com\/maps\/dir\/.*waypoints=/);
  await page.getByRole("link", { name: "Cash", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Cash with you" })).toBeVisible();
  await expect(page.getByText("No cash with you right now.")).toBeVisible();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Couldn’t deliver" })).toBeVisible();
  await expect(page.getByText("Gate locked, nobody picks up")).toBeVisible();
  if (out) await page.screenshot({ path: `${out}/${info.project.name}_rider-history.png`, fullPage: true });
  // from a stop: pick what's wrong, the shop is told
  await page.goto(`/delivery/orders/${ids["MISS-START-1"]}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("The parcel is damaged").check();
  if (out) await page.screenshot({ path: `${out}/${info.project.name}_rider-stop-on-the-way.png`, fullPage: true });
  await page.getByRole("button", { name: "Tell the shop" }).click();
  await expect(page.getByText("The shop has been told.")).toBeVisible();
  await page.context().close();
});
