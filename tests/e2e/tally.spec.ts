// The Tally portal on its own address, at desktop and phone width: an owner lets an admin and a new number in from
// Staff & roles, the accountant signs in there, fills in names and ledgers, and makes and downloads a file;
// anyone else is kept out, and Tally opens nothing else of the shop.
import { test, expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { Order } from "../../src/lib/commerce/models";
import { Product, ProductVariant, User } from "../../src/lib/db/models";
import { tallyOrigin } from "../../src/lib/tally/site";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const ORIGIN = process.env.E2E_ORIGIN ?? "http://127.0.0.1:3002";
const TALLY = tallyOrigin(ORIGIN);
const PASSWORD = "Local-test-password-123";
const EMAILS = { customer: "customer@demo.ags.test", admin: "admin@demo.ags.test", owner: "super-admin@demo.ags.test" };
const ACCOUNTANT = "9812345670";
const out = process.env.SHOT_DIR;
let itemName: string;

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  execFileSync("npx", ["tsx", "scripts/seed.ts", "--demo-accounts"], {
    env: { ...process.env, MONGODB_URI: uri, AUTH_SECRET: "e2e-local-only-secret-repeated-000000000", APP_ORIGIN: ORIGIN, SEED_DEMO: "true", NODE_ENV: "test" },
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await User.findOneAndUpdate({ roles: ["customer"] }, { email: EMAILS.customer, passwordHash });
  await User.updateMany({ email: { $in: [EMAILS.admin, EMAILS.owner] } }, { passwordHash });
  const pack = (await ProductVariant.findOne({ active: { $ne: false } }).sort({ sku: 1 }))!;
  const product = (await Product.findByIdAndUpdate(pack.productId, { gstRatePercent: 18, hsnCode: "4820" }))!;
  itemName = `${product.name.en}, ${pack.label}`;
  const customer = (await User.findOne({ email: EMAILS.customer }))!;
  await Order.create({
    customerId: customer._id,
    number: "AGS-20261211-90001",
    idempotencyKey: "tally-portal",
    items: [{ variantId: pack._id, name: product.name.en, label: pack.label, quantity: 2, pricePaise: 11800, linePaise: 23600, billed: { mrpPaise: 12000, gstRatePercent: 18, hsnCode: "4820" } }],
    address: { name: "Asha Patil", phone: "9123456780", line: "12 Station Road" },
    paymentMethod: "cod",
    paymentStatus: "paid",
    orderStatus: "confirmed",
    deliveryStatus: "delivered",
    subtotalPaise: 23600,
    deliveryPaise: 0,
    totalPaise: 23600,
    bill: { issuedAt: new Date("2026-12-11T12:00:00+05:30"), seller: { legalName: "Agarwal", gstin: "27AAAAA0000A1Z5" } },
  });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function open(browser: Browser, info: TestInfo, origin: string, who?: keyof typeof EMAILS): Promise<Page> {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
  const page = await (await browser.newContext({ baseURL: origin, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor })).newPage();
  if (!who) return page;
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(EMAILS[who]);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 60_000 });
  return page;
}

test("an owner lets people in, and the accountant sees only Tally", async ({ browser }, info) => {
  test.setTimeout(5 * 60_000);
  const shot = async (page: Page, name: string) => {
    if (out) await page.screenshot({ path: `${out}/${info.project.name}-tally-${name}.png`, fullPage: true });
  };

  // nobody else gets in: a stranger's number, or an admin the owner hasn't added
  const accountant = await open(browser, info, TALLY);
  await accountant.goto("/names");
  await expect(accountant.getByRole("heading", { name: "Sign in to Tally" })).toBeVisible();
  await accountant.getByLabel("Mobile number").fill(ACCOUNTANT);
  await expect(accountant.getByText("This can’t open Tally.")).toBeVisible();
  const admin = await open(browser, info, TALLY, "admin");
  await expect(admin.getByRole("heading", { name: "This account can’t open Tally" })).toBeVisible();
  await expect(admin.getByRole("navigation", { name: "Tally" })).toHaveCount(0);
  await shot(admin, "kept-out");
  expect((await admin.request.get(`${TALLY}/api/staff/export/tally?file=2026-12-11T00:00:00.000Z`)).status()).toBe(403);

  // the owner adds the admin, and a number nobody has used
  const owner = await open(browser, info, ORIGIN, "owner");
  await owner.goto("/super-admin/staff");
  const access = owner.locator("#tally-access");
  await expect(access.getByText("Only owners can open Tally")).toBeVisible();
  const adminPhone = (await User.findOne({ email: EMAILS.admin }))!.phone!;
  await access.getByLabel("Mobile number").fill(adminPhone);
  await access.getByRole("button", { name: "Give access" }).click();
  await expect(access.getByText("can open Tally now.")).toBeVisible();
  await access.getByLabel("Mobile number").fill(ACCOUNTANT);
  await access.getByRole("button", { name: "Give access" }).click();
  await expect(access.getByText("No account has this number yet.")).toBeVisible();
  await expect(access.getByLabel("Mobile number")).toHaveValue(ACCOUNTANT);
  await access.getByLabel("Name").fill("Ravi Accountant");
  await access.getByRole("button", { name: "Give access" }).click();
  await expect(access.getByText("Account made for Ravi Accountant.")).toBeVisible();
  const row = (name: string) => access.getByRole("row", { name });
  await expect(row("Ravi Accountant")).toContainText("Customer");
  await expect(row(adminPhone)).toContainText("Admin");
  await shot(owner, "access");

  // the admin is in at once, still an admin on the shop's own address
  await admin.getByRole("link", { name: "Try again" }).click();
  await expect(admin.getByRole("heading", { name: "Bills", exact: true })).toBeVisible();

  // the accountant's first time: a code to the number, then a password of their own
  await accountant.reload();
  await accountant.getByLabel("Mobile number").fill(ACCOUNTANT);
  await accountant.getByRole("button", { name: "Send code" }).click();
  await accountant.getByLabel("New password").fill(PASSWORD);
  await accountant.getByLabel("Confirm password").fill(PASSWORD);
  await accountant.getByLabel("Verification code").fill("246810");
  await accountant.getByRole("button", { name: "Save password & sign in" }).click();
  await expect(accountant.getByRole("heading", { name: "Bills", exact: true })).toBeVisible({ timeout: 60_000 });
  expect(accountant.url()).toBe(`${TALLY}/`);

  // ledgers, then the name the bill waits for
  const menu = accountant.getByRole("navigation", { name: "Tally" });
  await menu.getByRole("link", { name: "Ledgers" }).click();
  await accountant.getByLabel("Start with bills from").fill("2026-12-10");
  await accountant.getByLabel("Bank").fill("HDFC Bank");
  const goods = accountant.getByRole("group", { name: "Goods at 18% GST" });
  await goods.getByLabel("Sales").fill("Sales 18%");
  await goods.getByLabel("CGST 9%").fill("CGST 9%");
  await goods.getByLabel("SGST 9%").fill("SGST 9%");
  await accountant.getByRole("button", { name: "Save ledgers" }).click();
  await expect(accountant.getByText("Ledgers saved.")).toBeVisible();
  await expect(goods.getByLabel("Sales")).toHaveValue("Sales 18%");
  await shot(accountant, "ledgers");
  await menu.getByRole("link", { name: "Bills" }).click();
  await accountant.getByRole("table", { name: "Names to fill in" }).getByRole("link", { name: itemName }).click();
  await expect(menu.getByRole("link", { name: "Item names" })).toHaveAttribute("aria-current", "page");
  await accountant.getByLabel(itemName).fill("Tally item & one");
  await accountant.getByRole("button", { name: "Save names" }).click();
  await expect(accountant.getByRole("heading", { name: "Nothing to fill in" })).toBeVisible();

  // the file, and what is in it
  await menu.getByRole("link", { name: "Bills" }).click();
  await accountant.getByRole("button", { name: "Make a file with 1 bill" }).click();
  await expect(accountant.getByText("File made with 1 bill.")).toBeVisible();
  await shot(accountant, "bills");
  const link = accountant.getByRole("link", { name: "Download", exact: true });
  const [download] = await Promise.all([accountant.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^tally-.*-1-bills\.xml$/);
  const file = await accountant.request.get(`${TALLY}${await link.getAttribute("href")}`);
  expect(file.status()).toBe(200);
  expect(await file.text()).toContain("<STOCKITEMNAME>Tally item &#38; one</STOCKITEMNAME>");

  // none of the shop is on this address, and the shop's staff pages don't know the accountant
  for (const path of ["/admin", "/catalog", "/super-admin/staff", "/cart"]) expect((await accountant.request.get(`${TALLY}${path}`)).status(), path).toBe(404);
  await accountant.goto(`${ORIGIN}/login`);
  await accountant.getByLabel("Mobile number").fill(ACCOUNTANT);
  await accountant.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await accountant.getByRole("button", { name: "Sign in", exact: true }).click();
  await accountant.waitForURL((url) => url.pathname !== "/login", { timeout: 60_000 });
  await accountant.goto(`${ORIGIN}/admin`);
  await expect(accountant.getByRole("heading", { name: "Access restricted" })).toBeVisible();
  for (const report of ["orders", "low-stock"]) expect((await accountant.request.get(`${ORIGIN}/api/staff/export/${report}`)).status(), report).toBe(403);

  // taken away: the next tap is refused
  await row("Ravi Accountant").getByRole("button", { name: "Remove" }).click();
  await expect(row("Ravi Accountant")).toHaveCount(0);
  await accountant.goto(`${TALLY}/ledgers`);
  await expect(accountant.getByRole("heading", { name: "This account can’t open Tally" })).toBeVisible();
  await accountant.getByRole("button", { name: "Sign out" }).click();
  await expect(accountant.getByRole("heading", { name: "Sign in to Tally" })).toBeVisible();

  // the admin has no Tally in its menu; an old bookmark leads to the portal
  await owner.goto("/super-admin/tally");
  await owner.waitForURL(`${TALLY}/**`);
});
