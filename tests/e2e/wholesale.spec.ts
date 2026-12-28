import { test, expect, devices, type Browser, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../../src/lib/db/models";
import { Sequence, SystemSetting } from "../../src/lib/commerce/models";
import { siteOrigin } from "../../src/lib/sites";
import { WholesaleBill, WholesaleInvite, WholesaleItem, WholesaleKhata, WholesaleOrder, WholesaleShop, WholesaleShopRate } from "../../src/lib/wholesale/models";

/**
 * Wholesale from the first switch to a shop's bill, on both addresses:
 * E2E_HOST=agarwal.test npx playwright test tests/e2e/wholesale.spec.ts --project=chromium
 * Staff are at a computer; every shop is on a phone.
 */
const SHOP = process.env.E2E_ORIGIN!;
test.skip(!process.env.E2E_HOST, "needs E2E_HOST=agarwal.test: names under localhost can't share a login");
const WHOLESALE = siteOrigin("wholesaler", SHOP);
const uri = process.env.E2E_MONGODB_URI!;
const PASSWORD = "Local-test-password-123";
const CODE = "246810";
const OWNER = { phone: "9000000051", email: "wholesale-owner@e2e.test", name: "Olive Owner", roles: ["super-admin"] };
const COUNTER = { phone: "9000000052", email: "wholesale-counter@e2e.test", name: "Ravi Counter", roles: ["counter"] };
const RETAIL = { phone: "9000000053", email: "wholesale-retail@e2e.test", name: "Priya Retail", roles: ["customer"] };
const PHONES = ["9811100011", "9811100012", "9811100013"];
const RECORDS = [WholesaleBill, WholesaleInvite, WholesaleItem, WholesaleKhata, WholesaleOrder, WholesaleShop, WholesaleShopRate];
const mode = (value: object) => SystemSetting.updateOne({ key: "shop-wholesale" }, { $set: { value } }, { upsert: true });
const freshLimits = () => Promise.all(["ratelimits", "authRateLimits"].map((name) => mongoose.connection.collection(name).deleteMany({})));

async function clean() {
  await User.deleteMany({ phone: { $in: [OWNER.phone, COUNTER.phone, RETAIL.phone, ...PHONES] } });
  for (const model of RECORDS) await (model as mongoose.Model<unknown>).deleteMany({});
  await SystemSetting.deleteOne({ key: "shop-wholesale" });
  await Sequence.deleteMany({ key: /^wholesale/ });
  await freshLimits();
}
test.beforeAll(async () => {
  await mongoose.connect(uri);
  await clean();
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await User.create([OWNER, COUNTER, RETAIL].map((person) => ({ ...person, passwordHash, phoneVerified: true })));
});
test.afterAll(async () => {
  await clean();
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
const phone = async (browser: Browser) => (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
/** Opens a staff page and waits for all of it: while it streams in, a part is there twice for a moment, once hidden. */
async function openStaff(page: Page, path: string) {
  await page.goto(`${SHOP}${path}`);
  await allThere(page);
}
async function allThere(page: Page) {
  await expect(page.locator("main h1").first()).toBeVisible();
  await expect(page.locator("div[hidden][id^='S:']")).toHaveCount(0);
}
/** Asked by the page itself, with its own login: only the browser knows where agarwal.test is. */
const ask = (page: Page, path: string) => page.evaluate(async (url) => { const answer = await fetch(url); return { status: answer.status, text: await answer.text() }; }, path);
const itemsInDb = async () =>
  (await WholesaleItem.countDocuments()) ||
  WholesaleItem.create([
    { name: "Reynolds 045 pens", unit: "dozen", step: 1, mrpPaise: 12000, slabs: [{ minQuantity: 1, pricePaise: 10000 }, { minQuantity: 10, pricePaise: 9500 }], gstRatePercent: 18, hsnCode: "9608", category: "Pens" },
    { name: "Classmate notebook 172 pages", unit: "piece", step: 6, mrpPaise: 6000, slabs: [{ minQuantity: 12, pricePaise: 4800 }], gstRatePercent: 0, hsnCode: "4820", category: "Notebooks" },
  ]);

test("switched off, nobody sees it; the owner switches testing on and bills a walk-in", async ({ page, browser }) => {
  await signIn(page, SHOP, OWNER);
  await openStaff(page, "/admin/wholesale/bill");
  await expect(page).toHaveURL(/\/super-admin#wholesale$/);
  await allThere(page);
  await expect(page.getByRole("link", { name: "New bill", exact: true }).and(page.locator("nav a"))).toHaveCount(0);
  const visitor = await phone(browser);
  await visitor.goto(WHOLESALE);
  await expect(visitor.getByRole("heading", { name: "We are opening soon" })).toBeVisible();

  const section = page.locator("#wholesale");
  await section.getByLabel("Wholesale is").selectOption("testing");
  await section.getByRole("button", { name: "Save wholesale" }).click();
  await expect(section.getByText("Wholesale settings saved.")).toBeVisible();
  await itemsInDb();
  await openStaff(page, "/admin/wholesale/bill");
  await page.getByRole("combobox", { name: "Items" }).fill("reyn");
  await page.keyboard.press("Enter");
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Next item" }).fill("classmate");
  await page.keyboard.press("Enter");
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await page.getByRole("radio", { name: "Cash" }).check();
  await page.getByRole("button", { name: /^Save bill · ₹776/ }).click();
  await expect(page.getByRole("heading", { name: "TEST/00001 is saved" })).toBeVisible();
  // the paper itself, as it prints
  const bill = (await WholesaleBill.findOne({ number: "TEST/00001" }))!;
  expect((await ask(page, `/api/wholesale/bills/${bill._id}`)).text).toContain("Test · not a bill");
  // the shops' site stays shut while testing
  await visitor.goto(WHOLESALE);
  await expect(visitor.getByRole("heading", { name: "We are opening soon" })).toBeVisible();
  expect(bill).toMatchObject({ totalPaise: 77600, test: true });
});

test("an invited shop registers on its phone, orders, and sees its bill and khata", async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  await mode({ mode: "live", open: true, limitPercent: 10 });
  await freshLimits();
  await itemsInDb();
  await signIn(page, SHOP, OWNER);
  await openStaff(page, "/admin/wholesale/shops/invite");
  await page.getByLabel(/^Shop’s name or a note/).fill("Pen shop, Roha");
  await page.getByRole("button", { name: "Make the invitation" }).click();
  await expect(page.getByRole("heading", { name: "Send this to someone you trust" })).toBeVisible();
  const { code } = (await WholesaleInvite.findOne({ note: "Pen shop, Roha" }).lean<{ code: string }>())!;
  const link = `${WHOLESALE}/invite/${code}`;

  const shop = await phone(browser);
  await shop.goto(link);
  await shop.goto(link); // opening it again uses nothing up
  await shop.getByLabel("Your mobile number").fill(PHONES[0]);
  await shop.getByRole("button", { name: "Send me a code" }).click();
  await shop.getByLabel("Code").fill("111111");
  await shop.getByLabel("Your name").fill("Sunil Shah");
  await shop.getByLabel("Your shop’s name").fill("Sai Stationery");
  await shop.getByLabel("Choose a password").fill(PASSWORD);
  await shop.getByRole("button", { name: "Start" }).click();
  // a wrong code keeps everything typed
  await expect(shop.getByText("That code isn’t right")).toBeVisible();
  await expect(shop.getByLabel("Your shop’s name")).toHaveValue("Sai Stationery");
  await shop.getByLabel("Code").fill(CODE);
  await shop.getByRole("button", { name: "Start" }).click();
  await expect(shop.getByRole("heading", { name: "Sai Stationery" })).toBeVisible();
  // the same person, later: straight in. Anyone else: used
  await shop.goto(link);
  await expect(shop).toHaveURL(`${WHOLESALE}/`);
  const other = await phone(browser);
  await other.goto(link);
  await expect(other.getByRole("heading", { name: "This invitation has been used" })).toBeVisible();
  // one login for both addresses
  await shop.goto(`${SHOP}/account`);
  await expect(shop.getByRole("heading", { name: "Hello, Sunil Shah" })).toBeVisible();
  await expect(shop.getByRole("link", { name: /^Wholesale .*Sai Stationery/ })).toHaveAttribute("href", WHOLESALE);

  // the order, with one line in words
  await shop.goto(`${WHOLESALE}/items`);
  await shop.getByRole("searchbox", { name: "Search items" }).fill("reyn");
  await expect(shop.locator(".ws-item")).toHaveCount(1);
  await shop.getByRole("button", { name: /^Add 1 dozen of Reynolds/ }).click();
  await shop.getByRole("textbox", { name: "How many of Reynolds 045 pens" }).fill("10");
  await shop.getByRole("textbox", { name: "How many of Reynolds 045 pens" }).press("Enter");
  await expect(shop.getByText("₹950", { exact: true })).toBeVisible();
  await shop.getByRole("link", { name: "See my list (1)" }).click();
  await shop.getByLabel("Item", { exact: true }).fill("Blue chart paper");
  await shop.getByLabel("How many", { exact: true }).fill("20");
  await shop.getByRole("button", { name: "Add", exact: true }).click();
  await shop.reload(); // the list is kept on the phone
  await expect(shop.getByRole("heading", { name: "Blue chart paper" })).toBeVisible();
  await shop.getByRole("button", { name: "Send my list" }).click();
  await expect(shop.getByText("We have your list.")).toBeVisible();

  // staff answer: the pens in full, and a rate for what was written in words, so the shop must say OK
  const order = (await WholesaleOrder.findOne())!;
  await openStaff(page, `/admin/wholesale/orders/${order._id}`);
  await page.getByRole("button", { name: "We have it all" }).click();
  await page.getByLabel("Rate for one Blue chart paper, in rupees").fill("8");
  await page.getByRole("button", { name: /^Send the answer · ₹1,110/ }).click();
  await expect(page.getByText("Waiting for the shop").first()).toBeVisible();
  await shop.goto(`${WHOLESALE}/`);
  await shop.getByRole("link", { name: /Please check and say OK/ }).click();
  await shop.getByRole("button", { name: "OK, pack it" }).click();
  await expect(shop.getByText("We are packing it")).toBeVisible();

  // udhaar for this shop, then the bill from the order
  await WholesaleShop.updateOne({ name: "Sai Stationery" }, { creditLimitPaise: 500000, creditDays: 15 });
  await openStaff(page, `/admin/wholesale/bill?order=${order._id}`);
  await expect(page.getByRole("heading", { name: "Sai Stationery" })).toBeVisible();
  await expect(page.getByText("udhaar left ₹5,000")).toBeVisible();
  await page.getByLabel("GST rate of Blue chart paper").selectOption("5");
  await page.getByRole("radio", { name: "Udhaar" }).check();
  await page.getByRole("button", { name: /^Save bill · ₹1,110/ }).click();
  await expect(page.getByRole("heading", { name: /^W\/\d\d-\d\d\/00001 is saved$/ })).toBeVisible();

  await shop.goto(`${WHOLESALE}/khata`);
  await expect(shop.locator(".ws-khata-total")).toContainText("₹1,110");
  await shop.getByRole("link", { name: /^W\// }).first().click();
  await expect(shop.getByRole("heading", { name: /^Bill W\// })).toBeVisible();
  const billId = shop.url().split("/").pop();
  // another customer's phone, and a signed-out one, are told there is no such bill
  const stranger = await phone(browser);
  await stranger.goto(WHOLESALE);
  expect((await ask(stranger, `/api/wholesale/bills/${billId}`)).status).toBe(401);
  await signIn(stranger, SHOP, RETAIL);
  expect((await ask(stranger, `/api/wholesale/bills/${billId}`)).status).toBe(404);
  await stranger.goto(`${WHOLESALE}/items`);
  await expect(stranger).toHaveURL(`${WHOLESALE}/`);
});

test("a shop asks without an invitation, and waits for the owner", async ({ page, browser }) => {
  await mode({ mode: "live", open: true, limitPercent: 10 });
  await freshLimits();
  await itemsInDb();
  const shop = await phone(browser);
  await shop.goto(WHOLESALE);
  await shop.getByRole("link", { name: "Ask for an account" }).click();
  await shop.getByLabel("Your mobile number").fill(PHONES[1]);
  await shop.getByRole("button", { name: "Send me a code" }).click();
  await shop.getByLabel("Code").fill(CODE);
  await shop.getByLabel("Your name").fill("Om Patil");
  await shop.getByLabel("Choose a password").fill(PASSWORD);
  await shop.getByRole("button", { name: "Go on" }).click();
  await shop.getByLabel("Shop’s name").fill("Om General Stores");
  await shop.getByLabel("Shop’s address").fill("Station Road");
  await shop.getByLabel("Town or village").fill("Roha");
  await shop.getByRole("button", { name: "Ask for an account" }).click();
  await expect(shop.getByText("Add your GSTIN, or a photo of your shop from outside.")).toBeVisible();
  await shop.getByLabel("GSTIN").fill("27AAPFU0939F1ZV");
  await shop.getByRole("button", { name: "Ask for an account" }).click();
  await expect(shop.getByRole("heading", { name: "We’re checking Om General Stores" })).toBeVisible();
  await shop.goto(`${WHOLESALE}/items`);
  await expect(shop).toHaveURL(`${WHOLESALE}/`);

  await signIn(page, SHOP, OWNER);
  const { _id } = (await WholesaleShop.findOne({ name: "Om General Stores" }))!;
  await openStaff(page, `/admin/wholesale/shops/${_id}`);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await shop.goto(`${WHOLESALE}/items`);
  await expect(shop.getByRole("button", { name: /^Add 1 dozen of Reynolds/ })).toBeVisible();
});

test("the counter opens wholesale only, and an invitation for a number is no use to another", async ({ page, browser }) => {
  await mode({ mode: "live", open: true, limitPercent: 10 });
  await freshLimits();
  await signIn(page, SHOP, COUNTER);
  await expect(page).toHaveURL(`${SHOP}/admin/wholesale/bill`);
  for (const path of ["/admin", "/admin/customers", "/admin/wholesale/shops", "/admin/wholesale/items", "/super-admin"]) {
    await page.goto(`${SHOP}${path}`);
    await expect(page, path).toHaveURL(/\/forbidden$/);
  }
  const owner = await User.findOne({ phone: OWNER.phone });
  const code = "NumberInvitation00000000";
  await WholesaleInvite.create({ code, phone: PHONES[2], sentBy: owner!._id, expiresAt: new Date(Date.now() + 86400_000) });
  // signed in as someone else: it says so, and the code goes to the invited number, never shown whole
  const stranger = await phone(browser);
  await signIn(stranger, WHOLESALE, RETAIL);
  await stranger.goto(`${WHOLESALE}/invite/${code}`);
  await expect(stranger.getByText("You are signed in with another number.")).toBeVisible();
  expect(await stranger.content()).not.toContain(PHONES[2]);
  await stranger.getByRole("button", { name: "Send me a code" }).click();
  await expect(stranger.getByLabel("Code")).toBeVisible();
  expect(await stranger.content()).not.toContain(PHONES[2]);
  expect((await WholesaleInvite.findOne({ code }))!.open).toBe(true);
});
