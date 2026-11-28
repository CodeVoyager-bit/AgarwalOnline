// Delivery PIN codes: the address form has no service area to pick, only a PIN code from the list the
// owner and admins keep on /admin/pin-codes. An admin adds a PIN code, a customer picks it and the
// address lands in that PIN's area, the admin takes it off again, and a customer can't open the page.
import { test, expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { AuditLog, ServiceArea, User } from "../../src/lib/db/models";
import { Address } from "../../src/lib/commerce/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const PASSWORD = "Local-test-password-123";
let areaId = "";

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const area = await ServiceArea.create({
    key: "fictional-e2e",
    name: "Fictional test area",
    enabled: true,
    pincodes: ["999999"],
    feePaise: 3000,
  });
  areaId = String(area._id);
  // an area that is switched off: listed for staff, never offered to customers
  await ServiceArea.create({ key: "switched-off-e2e", name: "Switched off area", enabled: false, pincodes: ["888888"] });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await User.create([
    { phone: "9000000061", name: "Fictional Admin", email: "pins-admin@e2e.test", roles: ["customer", "admin"], passwordHash },
    { phone: "9000000062", name: "Fictional Customer", email: "pins-customer@e2e.test", roles: ["customer"], passwordHash },
  ]);
});

test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

/** One sign-in per person, in a browser of their own on this project's screen (sign-ins are rate limited). */
async function signedIn(browser: Browser, info: TestInfo, email: string): Promise<Page> {
  const { baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use;
  const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  return page;
}

test("admins keep the PIN code list that the address form offers", async ({ browser }, info) => {
  test.slow();
  const admin = await signedIn(browser, info, "pins-admin@e2e.test");
  const customer = await signedIn(browser, info, "pins-customer@e2e.test");

  // a customer can't open the staff page
  await customer.goto("/admin/pin-codes");
  await expect(customer).toHaveURL(/\/forbidden/);

  // the admin sees every PIN code with its area; one area is switched on, so a new PIN joins it
  await admin.goto("/admin/pin-codes");
  await expect(admin.getByRole("heading", { name: "Delivery PIN codes", level: 1 })).toBeVisible();
  await expect(admin.locator(".results-line")).toContainText("2 PIN codes");
  await expect(admin.getByText("Adds to Fictional test area.")).toBeVisible();
  const add = admin.locator(".pin-add");
  // one PIN code, one area: a PIN that is already listed, here or in another area, is refused
  await add.getByLabel("PIN code").fill("999999");
  await add.getByRole("button", { name: "Add PIN code" }).click();
  await expect(add.locator(".error-message")).toContainText("PIN code 999999 is already on the list.");
  await add.getByLabel("PIN code").fill("888888");
  await add.getByRole("button", { name: "Add PIN code" }).click();
  await expect(add.locator(".error-message")).toContainText("PIN code 888888 is already in Switched off area");
  await add.getByLabel("PIN code").fill("999998");
  await add.getByRole("button", { name: "Add PIN code" }).click();
  await expect(add.locator(".success-message")).toContainText("999998 added");
  await expect(admin.getByRole("button", { name: "Remove 999998" })).toBeVisible();

  // the customer picks it from the list (the switched-off area's PIN isn't offered), and the address
  // lands in that PIN's area
  await customer.goto("/account/addresses");
  await expect(customer.locator(".delivering-note")).toContainText("Delivering in Fictional test area");
  const pin = customer.getByLabel("PIN code");
  await expect(pin.locator("option")).toHaveText(["Choose your PIN code", "999998", "999999"]);
  await customer.getByLabel("Recipient name").fill("Fictional Customer");
  await customer.getByLabel("Mobile number").fill("9000000062");
  await customer.getByLabel("House, building, street").fill("Fictional House 3, Test Street");
  await pin.selectOption("999998");
  await customer.getByRole("button", { name: "Save address" }).click();
  await expect(customer.locator(".success-message")).toContainText("Address saved");
  const saved = await Address.findOne({ pin: "999998" });
  expect(String(saved?.areaId)).toBe(areaId);

  // taking it off asks first, and says a saved address uses it
  await admin.reload();
  await admin.getByRole("button", { name: "Remove 999998" }).click();
  const confirm = admin.getByRole("alertdialog", { name: "Remove 999998?" });
  await expect(confirm).toContainText("the 1 saved address that uses it");
  await confirm.getByRole("button", { name: "Yes, remove 999998" }).click();
  // its row goes
  await expect(admin.getByRole("button", { name: "Remove 999998" })).toHaveCount(0);
  await expect(admin.locator(".results-line")).toContainText("2 PIN codes");

  // the customer's list no longer has it, and their saved address says why its PIN is empty
  await customer.reload();
  await customer.locator("details.address-card summary").click();
  await expect(customer.getByText("We don’t deliver to 999998 any more. Pick one from the list.")).toBeVisible();
  await expect(customer.locator(".panel:not(.address-card)").getByLabel("PIN code").locator("option")).toHaveText([
    "Choose your PIN code",
    "999999",
  ]);

  // both changes are in the audit trail
  expect(await AuditLog.countDocuments({ action: { $in: ["service-area.pin-add", "service-area.pin-remove"] } })).toBe(2);
  await admin.context().close();
  await customer.context().close();
});
