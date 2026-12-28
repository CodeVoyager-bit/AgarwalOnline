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
  await expect(admin.getByRole("heading", { name: "Make a file", exact: true })).toBeVisible();

  // the accountant's first time: a code to the number, then a password of their own
  await accountant.reload();
  await accountant.getByLabel("Mobile number").fill(ACCOUNTANT);
  await accountant.getByRole("button", { name: "Send code" }).click();
  await accountant.getByLabel("New password").fill(PASSWORD);
  await accountant.getByLabel("Confirm password").fill(PASSWORD);
  await accountant.getByLabel("Verification code").fill("246810");
  await accountant.getByRole("button", { name: "Save password & sign in" }).click();
  await expect(accountant.getByRole("heading", { name: "Make a file", exact: true })).toBeVisible({ timeout: 60_000 });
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
  await menu.getByRole("link", { name: "Website bills" }).click();
  await accountant.getByRole("table", { name: "Names to fill in" }).getByRole("link", { name: itemName }).click();
  await expect(menu.getByRole("link", { name: "Item names" })).toHaveAttribute("aria-current", "page");
  await accountant.getByLabel(itemName).fill("Tally item & one");
  await accountant.getByRole("button", { name: "Save names" }).click();
  await expect(accountant.getByRole("heading", { name: "Nothing to fill in" })).toBeVisible();

  // the file, and what is in it
  await menu.getByRole("link", { name: "Make a file" }).click();
  await expect(accountant.getByRole("row", { name: "Website bills" })).toContainText("₹236");
  await accountant.getByRole("button", { name: "Make the file" }).click();
  await expect(accountant.getByText("File made with 1 entry.")).toBeVisible();
  await shot(accountant, "file");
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

test("a bank statement, a purchase bill and an own kind of entry go into one file", async ({ browser }, info) => {
  test.setTimeout(5 * 60_000);
  const page = await open(browser, info, TALLY, "owner");
  const shot = async (name: string) => {
    if (out) await page.screenshot({ path: `${out}/${info.project.name}-tally-${name}.png` });
  };
  const menu = page.getByRole("navigation", { name: "Tally" });
  const saved = () => expect(page.getByText("All changes saved")).toBeVisible();
  const cell = (label: string, row: number) => page.getByLabel(`${label}, row ${row}`, { exact: true });

  // the bank's ledger, then its statement: two payments to the same person and money in
  await menu.getByRole("link", { name: "Bank statement" }).click();
  await page.getByRole("link", { name: "Setup" }).click();
  await page.getByLabel("This account’s ledger in Tally").fill("HDFC Bank");
  await page.getByRole("button", { name: "Save setup" }).click();
  await page.getByRole("link", { name: "Open the sheet" }).click();
  await page.getByRole("button", { name: "Add a statement" }).click();
  const statement = [
    "HDFC BANK LTD,,,,,,",
    "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance",
    '05/12/26,UPI-RAMESH K-ramesh@ok-HDFC0001-6123-Tempo,6123,05/12/26,"1,500.00",,9000',
    "06/12/26,UPI-RAMESH K-ramesh@ok-HDFC0001-9987-Tempo,9987,06/12/26,700.00,,8300",
    "07/12/26,NEFT CR-SOMEONE NEW,N1,07/12/26,,250.00,8550",
  ].join("\n");
  const choose = () => page.getByLabel("Choose the statement (Excel or CSV)").setInputFiles({ name: "december.csv", mimeType: "text/csv", buffer: Buffer.from(statement) });
  await choose();
  await shot("import");
  await page.getByRole("button", { name: "Add 3 rows" }).click();
  await expect(page.getByText("3 rows added.")).toBeVisible();
  await expect(cell("Paid out", 1)).toHaveValue("1500");
  // the ledger chosen for one is suggested for the other, and waits for a yes
  await cell("Ledger in Tally", 1).fill("Tempo Charges");
  await cell("Ledger in Tally", 1).press("Enter");
  await expect(cell("Ledger in Tally", 2)).toHaveValue("Tempo Charges");
  await expect(page.getByRole("row").filter({ has: cell("Ledger in Tally", 1) })).toContainText("Ready: Payment");
  await page.getByRole("button", { name: "Accept 1 suggested" }).click();
  await expect(page.getByText("2 ready")).toBeVisible();
  await expect(page.getByText("1 to finish")).toBeVisible();
  await saved();
  await shot("bank");
  // the same statement again adds nothing, and what was typed is still there after a reload
  await page.reload();
  await expect(cell("Ledger in Tally", 2)).toHaveValue("Tempo Charges");
  await page.getByRole("button", { name: "Add a statement" }).click();
  await choose();
  await page.getByRole("button", { name: "Add 3 rows" }).click();
  await expect(page.getByText("0 rows added. 3 already here, left out.")).toBeVisible();

  // a purchase bill with two items, typed with Enter alone
  await menu.getByRole("link", { name: "Purchase bills" }).click();
  await expect(page.getByRole("heading", { name: "Purchase bills" })).toBeVisible();
  await cell("Date", 1).click();
  for (const typed of ["5/12/26", "Classmate Traders", "CT/101", "Pen", "10", "10", "18", "", "171", "", "", "", "Notebook", "2", "25", "5"]) {
    if (typed) await page.keyboard.type(typed);
    await page.keyboard.press("Enter");
  }
  await expect(cell("Date", 1)).toHaveValue("05-12-2026");
  await expect(cell("Item", 2)).toHaveValue("Notebook");
  await expect(page.getByRole("link", { name: "Setup has no ledger for purchases at 18%" })).toBeVisible();
  await saved();
  await page.getByRole("link", { name: "Setup", exact: true }).click();
  for (const rate of [5, 18])
    for (const [label, ledger] of [["Purchases", `Purchase ${rate}%`], ["CGST", `Input CGST ${rate / 2}%`], ["SGST", `Input SGST ${rate / 2}%`]])
      await page.getByLabel(`${label} at ${rate}%`, { exact: true }).fill(ledger);
  await page.getByLabel("Round off").fill("Round Off");
  await page.getByRole("button", { name: "Save setup" }).click();
  await page.getByRole("link", { name: "Open the sheet" }).click();
  await expect(page.getByText("Ready: ₹171")).toBeVisible();
  await shot("purchases");

  // a kind of entry of their own
  await menu.getByRole("link", { name: "Add a sheet" }).click();
  await page.getByLabel("Name").fill("Salaries");
  await page.getByRole("radio", { name: "Your own columns" }).check();
  await shot("new-sheet");
  await page.getByRole("button", { name: "Add the sheet" }).click();
  await expect(menu.getByRole("link", { name: "Salaries" })).toBeVisible();
  await page.getByLabel("Ledger of line 1").fill("Salaries");
  await page.getByLabel("Column name of line 2").fill("Paid");
  await page.getByRole("button", { name: "Save setup" }).click();
  await page.getByRole("link", { name: "Open the sheet" }).click();
  // cells copied from Excel
  await cell("Date", 1).focus();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "01-12-2026\t\t9000\tAsha\n02-12-2026\t\t\"8,500.00\"\tRavi");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(cell("Paid", 2)).toHaveValue("8500");
  await expect(page.getByText("2 ready (₹17,500)")).toBeVisible();
  await page.getByRole("button", { name: "Delete row 2" }).click();
  await expect(cell("Paid", 2)).toHaveValue("");
  await page.getByRole("button", { name: "Undo delete" }).click();
  // straight on to the file, before the last change has had time to save by itself; and Back shows what was typed
  await menu.getByRole("link", { name: "Website bills" }).click();
  await expect(page.getByRole("heading", { name: "Website bills" })).toBeVisible();
  await page.goBack();
  await expect(cell("Paid", 2)).toHaveValue("8500");
  await saved();
  // closing the tab halfway through a cell keeps the cell, and the browser asks first
  await cell("Note", 2).fill("Ravi K");
  expect(await page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
  await saved();
  await page.reload();
  await expect(cell("Note", 2)).toHaveValue("Ravi K");
  await menu.getByRole("link", { name: "Make a file" }).click();
  await expect(page.getByRole("row", { name: "Salaries" })).toContainText("₹17,500");
  await page.getByLabel("Put Purchase bills in the file").uncheck();
  await shot("home");
  await page.getByRole("button", { name: "Make the file" }).click();
  await expect(page.getByText("File made with 4 entries.")).toBeVisible();
  const file = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Download", exact: true }) }).first();
  await expect(file).toContainText("₹19,700");
  const xml = await (await page.request.get(`${TALLY}${await file.getByRole("link", { name: "Download", exact: true }).getAttribute("href")}`)).text();
  expect(xml.match(/<VOUCHER /g)).toHaveLength(4);
  expect(xml).not.toContain("Classmate");
  await expect(page.getByRole("row", { name: "Purchase bills" })).toContainText("₹171");

  // Tally refused it: taken back, everything is ready again
  await file.getByRole("button", { name: "Take back" }).click();
  await page.getByRole("button", { name: "Yes, take back" }).click();
  await expect(page.getByRole("row", { name: "Salaries" })).toContainText("₹17,500");
});
