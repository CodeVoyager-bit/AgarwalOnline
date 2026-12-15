import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import {
  User,
  Category,
  Product,
  ProductVariant,
  InventoryItem,
  ServiceArea,
} from "../../src/lib/db/models";
import {
  Address,
  Order,
  InventoryReservation,
} from "../../src/lib/commerce/models";
import { OrderFeedback } from "../../src/lib/feedback/models";
import { POLICY_VERSION } from "../../src/lib/legal/version";
import { Promotion } from "../../src/lib/promotions/models";
const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  const c = await Category.create({
    slug: "staples",
    name: { en: "Staples", mr: "धान्य" },
  });
  const p = await Product.create({
    slug: "everyday-basmati-rice",
    name: { en: "Everyday Basmati Rice", mr: "रोजचा बासमती तांदूळ" },
    description: { en: "Fictional test rice", mr: "प्रात्यक्षिक तांदूळ" },
    brand: "PANTRY SELECT",
    categoryId: c._id,
    categorySlug: "staples",
    status: "published",
    aliases: ["chawal"],
  });
  const v = await ProductVariant.create({
    productId: p._id,
    sku: "E2E-RICE",
    label: "1 kg",
    unit: "kg",
    packQuantity: 1,
    pricePaise: 10900,
    mrpPaise: 14000,
  });
  await InventoryItem.create({ variantId: v._id, onHand: 10 });
  const a = await ServiceArea.create({
    key: "fictional-e2e",
    name: "Fictional test area",
    enabled: true,
    pincodes: ["999999"],
    feePaise: 3000,
  });
  await User.create([
    {
      phone: "9000000081",
      name: "Fictional Admin",
      email: "admin@e2e.test",
      roles: ["customer", "admin"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000082",
      name: "Fictional Delivery",
      email: "delivery@e2e.test",
      roles: ["customer", "delivery"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000083",
      name: "Fictional Owner",
      email: "owner@e2e.test",
      roles: ["customer", "super-admin"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000089",
      name: "Fictional Friend",
      email: "friend@e2e.test",
      roles: ["customer"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    // signs in by password: one-time codes for the shared test number are rate limited across this file
    {
      phone: "9000000090",
      name: "Fictional Planner",
      email: "planner@e2e.test",
      roles: ["customer"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000091",
      name: "Fictional Parent",
      email: "parent@e2e.test",
      roles: ["customer"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000092",
      name: "Fictional Partner",
      email: "partner@e2e.test",
      roles: ["customer"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
    {
      phone: "9000000093",
      name: "Fictional Tabholder",
      email: "tabholder@e2e.test",
      roles: ["customer"],
      passwordHash: await bcrypt.hash("Local-test-password-123", 12),
    },
  ]);
  // the parent checks out a school kit, so they need somewhere to deliver it
  await Address.create({
    customerId: (await User.findOne({ email: "parent@e2e.test" }))!._id,
    name: "Fictional Parent",
    phone: "9000000091",
    line: "Fictional lane",
    pin: "999999",
    areaId: a._id,
    isDefault: true,
  });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
async function login(page: import("@playwright/test").Page) {
  if (await User.exists({ phone: "9000000088" })) {
    await page.goto("/login");
    await page.getByLabel("Mobile number").fill("9000000088");
    await page.getByLabel("Password", { exact: true }).fill("Local-test-password-123");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  } else {
    await page.goto("/signup");
    await page.getByLabel("Mobile number").fill("9000000088");
    await page.getByRole("button", { name: "Start account creation" }).click();
    await page.getByLabel("Your name").fill("Neighbour");
    await page.getByLabel("Create password").fill("Local-test-password-123");
    await page.getByLabel("Confirm password").fill("Local-test-password-123");
    await page.getByLabel("Verification code").fill("246810");
    await page.getByRole("button", { name: "Verify & continue" }).click();
  }
  // customers land in the shop after signing in; the account is one tap away
  await expect(page).toHaveURL("/");
  await page.goto("/account");
  await expect(
    page.getByRole("heading", { name: "Hello, Neighbour" }),
  ).toBeVisible();
}
test("customer OTP, basket, address, COD, tracking and cancellation", async ({
  page,
}) => {
  await login(page);
  // top-right account menu: customer links, no staff workspace
  if (await page.locator(".account-menu").isVisible()) {
    await page.locator(".account-menu > summary").click();
    await expect(page.getByRole("link", { name: "Orders", exact: true })).toBeVisible();
    await expect(page.getByText("Store workspace", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  const sessionCookie = (await page.context().cookies()).find(
    (c) => c.name === "ags_session",
  );
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");
  await page.goto("/products/everyday-basmati-rice");
  await page.getByRole("button", { name: "Add to basket" }).click();
  await expect(page.locator("main").getByText("1 in basket")).toBeVisible();
  // shown at once, saved just after: wait for the save before leaving the page
  await expect(page.locator("main .product-quantity").first()).toHaveAttribute("aria-busy", "false");
  await page.goto("/account/addresses");
  await page.getByLabel("Recipient name").fill("Fictional Neighbour");
  await page.getByLabel("Mobile number").fill("9000000088");
  await page
    .getByLabel("House, building, street")
    .fill("Fictional House 1, Test Street");
  // no service area to pick: the note says where we deliver, and the PIN code comes from the list
  // of PIN codes we deliver to, so one we don't (111111) can't be chosen
  await expect(page.locator(".delivering-note")).toContainText("Delivering in Fictional test area");
  await expect(page.getByLabel("Service area")).toHaveCount(0);
  const pin = page.getByLabel("PIN code");
  await expect(pin).toHaveValue("");
  await expect(pin.locator('option[value="999999"]')).toHaveCount(1);
  await expect(pin.locator('option[value="111111"]')).toHaveCount(0);
  await pin.selectOption("999999");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("status")).toContainText("Address saved");
  await page.goto("/checkout");
  // no time to pick: checkout says when to expect it
  await expect(page.locator(".delivery-eta")).toContainText(/Expected delivery: (today|tomorrow)/);
  await expect(
    page.getByRole("heading", { name: "Total to collect: ₹139" }),
  ).toBeVisible();
  // the box also agrees to the Terms, which open in a new tab so the checkout isn't lost
  const terms = page.locator(".checkout-summary").getByRole("link", { name: /Terms & Conditions/ });
  await expect(terms).toHaveAttribute("href", "/p/terms-and-conditions");
  await expect(terms).toHaveAttribute("target", "_blank");
  // checkout has two boxes now (Incognito order, and this one): the one that agrees to the Terms
  await page.getByRole("checkbox", { name: /I confirm this order/ }).check();
  await page
    .getByRole("button", { name: "Confirm Cash on Delivery order" })
    .click();
  await expect(page).toHaveURL(/\/account\/orders\/[a-f0-9]+/);
  await expect(page.getByText(/^Status: Order placed$/i)).toBeVisible();
  // the order keeps the Terms version that was ticked, and says so
  const placed = await Order.findById(page.url().split("/").pop());
  expect(placed.termsVersion).toBe(POLICY_VERSION);
  await expect(page.getByText(`Version ${POLICY_VERSION}`)).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Cancel this order" }).click();
  // the confirm dialog is aria-modal, so it must take focus and close on Escape
  await expect(
    page.getByRole("button", { name: /^Yes, / }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".confirm-modal")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cancel this order" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Cancel this order" }).click();
  await page.getByRole("button", { name: /^Yes, / }).click();
  await expect(
    page.getByText(/^Status: Cancelled$/i),
  ).toBeVisible();
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
});
test("multilingual search and empty results", async ({ page }) => {
  for (const q of ["Rice", "Chawal", "तांदूळ"]) {
    await page.goto(`/catalog?q=${encodeURIComponent(q)}`);
    await expect(
      page.getByRole("heading", { name: "Everyday Basmati Rice", exact: true }),
    ).toBeVisible();
  }
  await page.goto("/catalog?q=nothing-here");
  await expect(
    page.getByRole("heading", { name: "No products found" }),
  ).toBeVisible();
  // an old link asking for Marathi gets English: the site is English only
  await page.goto("/catalog?lang=mr");
  await expect(
    page.getByRole("heading", { name: "Everyday Basmati Rice", exact: true }),
  ).toBeVisible();
});
test("the shop is English only, even with an old Marathi cookie or ?lang=mr", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "ags_locale", value: "mr", url: baseURL! }]);
  for (const href of ["/", "/catalog", "/catalog?lang=mr", "/products/everyday-basmati-rice?lang=mr", "/p", "/p/privacy-policy", "/p/terms-and-conditions", "/login"]) {
    await page.goto(href);
    await expect(page.locator("html"), href).toHaveAttribute("lang", "en");
    await expect(page.getByRole("form", { name: "Language" }), href).toHaveCount(0);
    expect(await page.locator("body").innerText(), href).not.toMatch(/[\u0900-\u097F]/);
  }
  await page.goto("/products/everyday-basmati-rice");
  await expect(page.getByRole("heading", { level: 1, name: "Everyday Basmati Rice" })).toBeVisible();
});
test("staff login and delivery role restrictions", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill("delivery@e2e.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Local-test-password-123");
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL(/\/delivery/);
  // staff reach their workspace from the same account menu as customers
  await page.goto("/");
  if (await page.locator(".account-menu").isVisible()) {
    await page.locator(".account-menu > summary").click();
    await page.getByRole("link", { name: "My deliveries" }).click();
  } else {
    // phones hide the menu; the You tab's account page carries the workspace tile
    await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "You" }).click();
    await page.getByRole("link", { name: /Open your workspace/ }).click();
  }
  await expect(page).toHaveURL("/delivery");
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await page.goto("/super-admin");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
});

test("Super Admin manages staff and reviews the audit trail", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill("owner@e2e.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Local-test-password-123");
  await page.getByRole("button", { name: "Sign in with email" }).click();
  // owners open on the day's orders, with their settings one link away
  await expect(page).toHaveURL("/admin");
  await expect(
    page.getByRole("heading", { name: /^Good (morning|afternoon|evening), Fictional Owner$/ }),
  ).toBeVisible();

  await User.create({
    phone: "9000000085",
    name: "Picker Candidate",
    email: "picker@e2e.test",
    roles: ["customer"],
  });
  // Staff & roles sits in the folded Setup group on a wide screen, and in the More sheet on a phone
  const more = page.getByRole("navigation", { name: "Workspace tabs" }).getByRole("button", { name: "More" });
  if (await more.isVisible()) {
    await more.click();
    // every page is a tile in the sheet, Staff & roles among them
    const sheet = page.getByRole("dialog", { name: "Workspace menu" });
    await sheet.getByRole("link", { name: "Staff & roles" }).click();
  } else {
    const menu = page.getByRole("navigation", { name: "Staff workspace" });
    const setup = menu.getByRole("button", { name: /^Setup/ });
    if ((await setup.getAttribute("aria-expanded")) === "false") await setup.click();
    await menu.getByRole("link", { name: "Staff & roles" }).click();
  }
  // an existing account is picked from the list and given a role
  // the list answers as you type: no Find button to press
  await page.getByLabel("Name, phone or email").fill("Picker");
  await expect(page).toHaveURL(/find=Picker/);
  // one short row per account; Add opens the roles in a sheet, which is the confirming step
  await page.getByRole("button", { name: "Add Picker Candidate to the team" }).click();
  const sheet = page.getByRole("dialog", { name: "Add Picker Candidate as" });
  await sheet.getByLabel(/Delivery partner/).check();
  await sheet.getByRole("button", { name: "Add to team" }).click();
  await expect(page.getByRole("status")).toContainText("Picker Candidate is now on the team");
  expect((await User.findOne({ phone: "9000000085" }))!.roles).toEqual(["customer", "delivery"]);

  // someone with no account yet gets a new one
  await page.goto("/super-admin/staff");
  await page.getByText("Not in the list? Create a new account").click();
  const form = page.locator(".create-staff form");
  await form.getByLabel("Name").fill("New Delivery Partner");
  await form.getByLabel("Work email").fill("new-delivery@e2e.test");
  await form.getByLabel("Phone").fill("9000000084");
  await form.getByLabel("Role").selectOption("delivery");
  await form.getByLabel("Temporary password").fill("Temporary-password-123");
  await form.getByRole("button", { name: "Create account" }).click();
  // giving someone workspace access asks first
  await page.getByRole("button", { name: /^Yes, / }).click();
  await expect(page.getByRole("status")).toContainText("Staff account created");
  await expect(page.getByText("New Delivery Partner")).toBeVisible();

  await page.goto("/super-admin/audit");
  // inside main: in dev a hidden streamed copy of the page can linger beside it
  await expect(page.getByRole("main").getByText("staff.create", { exact: true })).toBeVisible();
  // searched by a person's name, the trail finds what was done to them: the record by name, the change in words, no JSON
  await page.getByRole("main").getByLabel(/^Search a product/).fill("Picker Candidate");
  await expect(page).toHaveURL(/q=Picker/);
  const granted = page.getByRole("main").getByRole("row").filter({ hasText: "staff.grant" }).first();
  // who did it and to whom are both links: the owner to their team page, the new team member to theirs
  await expect(granted.getByRole("link", { name: "Fictional Owner" })).toBeVisible();
  await expect(granted.getByRole("link", { name: "Picker Candidate" })).toBeVisible();
  await expect(granted.locator(".audit-changes")).toContainText("Role");
  await expect(page.getByRole("main").locator("pre")).toHaveCount(0);
  // the entry opens on its own page with every field it changed, old beside new
  await granted.locator(".audit-what a").click();
  await expect(page).toHaveURL(/\/super-admin\/audit\/[a-f\d]{24}$/);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Audit trail" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Picker Candidate" }).first()).toBeVisible();
  await expect(page.getByRole("main").getByText("staff.grant", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("mobile storefront stays within viewport and navigation is visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("combobox", { name: "Search products" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Shop by category" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Mobile navigation" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  // English only: no language switch on the strip
  await expect(page.locator(".top-strip").getByRole("form", { name: "Language" })).toHaveCount(0);
  await page.screenshot({
    path: ".local/mobile-storefront.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: ".local/desktop-storefront.png",
    fullPage: true,
  });
});

test("the phone top bar shows free delivery and the welcome code side by side, on one line", async ({ page }) => {
  const someone = new mongoose.Types.ObjectId();
  const [welcome] = await Promotion.create([
    {
      name: "Neighbourhood welcome",
      code: "LOCAL10",
      kind: "code",
      discountType: "percentage",
      discountValue: 10,
      minimumSubtotalPaise: 49900,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 86_400_000),
      active: true,
      welcome: true,
      createdBy: someone,
      updatedBy: someone,
    },
  ]);
  try {
    const strip = page.locator(".top-strip");
    for (const width of [320, 360, 412]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      const free = strip.locator(".strip-free");
      const code = strip.locator(".offer-code");
      await expect(free).toBeVisible();
      await expect(code).toHaveText("LOCAL10");
      const left = (await free.boundingBox())!;
      const right = (await code.boundingBox())!;
      const bar = (await strip.boundingBox())!;
      // side by side on one line, the code on the right, nothing past the screen's edge
      expect(Math.abs(left.y + left.height / 2 - (right.y + right.height / 2)), `${width}px`).toBeLessThan(8);
      expect(right.x, `${width}px`).toBeGreaterThan(left.x + left.width);
      expect(right.x + right.width, `${width}px`).toBeLessThanOrEqual(width);
      expect(bar.height, `${width}px`).toBeLessThanOrEqual(48);
    }
  } finally {
    await Promotion.deleteOne({ _id: welcome._id });
  }
});

test("core screens have no automated WCAG AA violations", async ({ page }) => {
  for (const path of ["/", "/catalog", "/login"]) {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  }
});

test("admin packing through partner delivery and cash reconciliation", async ({
  page,
  browser,
}) => {
  test.slow();
  await login(page);
  const customer = await User.findOne({ phone: "9000000088" });
  const variant = await ProductVariant.findOne({ sku: "E2E-RICE" });
  const order = await Order.create({
    customerId: customer!._id,
    number: "E2E-OPS-1",
    idempotencyKey: "e2e-ops",
    items: [
      {
        variantId: variant!._id,
        name: "Everyday Basmati Rice",
        label: "1 kg",
        quantity: 1,
        pricePaise: 10900,
        linePaise: 10900,
      },
    ],
    address: {
      name: "Fictional Customer",
      phone: "9000000088",
      line: "Fictional Test Street",
      pin: "999999",
      areaName: "Fictional test area",
    },
    deliveryDate: "2099-01-01",
    deliveryWindow: "As soon as possible",
    paymentMethod: "cod",
    subtotalPaise: 10900,
    deliveryPaise: 0,
    totalPaise: 10900,
  });
  await InventoryItem.updateOne(
    { variantId: variant!._id },
    { $inc: { reserved: 1 } },
  );
  await InventoryReservation.create({
    orderId: order._id,
    variantId: variant!._id,
    quantity: 1,
  });
  const adminContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3002",
    viewport: page.viewportSize()!,
  });
  const partnerContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3002",
    viewport: page.viewportSize()!,
  });
  const adminPage = await adminContext.newPage();
  const partnerPage = await partnerContext.newPage();
  try {
    for (const [p, email] of [
      [adminPage, "admin@e2e.test"],
      [partnerPage, "delivery@e2e.test"],
    ] as const) {
      await p.goto("/login");
      await p.getByRole("button", { name: "Email", exact: true }).click();
      await p.getByLabel("Email address").fill(email);
      await p
        .getByLabel("Password", { exact: true })
        .fill("Local-test-password-123");
      await p.getByRole("button", { name: "Sign in with email" }).click();
      // signed in once the page leaves /login; going on before that loses the session under load
      await p.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
    }
    await adminPage.goto(`/admin/orders/${order._id}`);
    await adminPage
      .getByRole("button", { name: "Confirm order", exact: true })
      .click();
    await adminPage.getByRole("button", { name: "Start picking" }).click();
    await adminPage.getByLabel("Packed quantity").fill("1");
    await adminPage
      .getByRole("button", { name: "Save packing checklist" })
      .click();
    await expect(adminPage.getByText("All quantities checked.")).toBeVisible();
    await adminPage.getByRole("button", { name: "Mark packed" }).click();
    await adminPage.getByRole("button", { name: "Ready for pickup" }).click();
    await adminPage
      .getByRole("combobox", { name: "Partner", exact: true })
      .selectOption({ label: "Fictional Delivery" });
    await adminPage
      .getByRole("button", { name: "Assign delivery", exact: true })
      .click();
    await expect(
      adminPage.getByText("delivery: unassigned → assigned"),
    ).toBeVisible();
    await partnerPage.goto(`/delivery/orders/${order._id}`);
    await partnerPage
      .getByRole("button", { name: "Start delivery", exact: true })
      .click();
    await expect(
      partnerPage.getByLabel("Customer delivery code"),
    ).toBeVisible();
    await page.goto(`/account/orders/${order._id}`);
    await expect(page.locator(".delivery-code")).toHaveText("246810");
    await partnerPage.getByLabel("Customer delivery code").fill("246810");
    await partnerPage.getByRole("checkbox").check();
    await partnerPage
      .getByRole("button", { name: "Verify code & mark delivered" })
      .click();
    await expect(partnerPage).toHaveURL(/\/delivery\?done=/);
    await expect(partnerPage.getByRole("status").filter({ hasText: /^Delivered / })).toBeVisible();
    // the customer signs in again in later tests; they've already said "Not now" to rating this order
    await OrderFeedback.create({ orderId: order._id, orderNumber: order.number, state: "skipped" });
    await adminPage.goto(`/admin/orders/${order._id}`);
    await adminPage
      .getByRole("button", { name: "Complete order", exact: true })
      .click();
    await adminPage
      .getByRole("button", { name: "Record cash handover" })
      .click();
  await adminPage.getByRole("button", { name: /^Yes, / }).click();
    await expect(
      adminPage.getByText("Cash reconciled", { exact: true }),
    ).toBeVisible();
  } finally {
    await adminContext.close();
    await partnerContext.close();
  }
});

test("customer and support exchange messages in real time", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.goto("/account/support");
  await page.getByLabel("Subject").fill("A question for the store");
  await page.getByRole("button", { name: "Start conversation" }).click();
  await expect(page).toHaveURL(/account\/support\/[a-f\d]+/);
  const conversationId = page.url().split("/").pop()!;
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3002",
    viewport: page.viewportSize()!,
  });
  const support = await context.newPage();
  try {
    await support.goto("/login");
    await support.getByRole("button", { name: "Email", exact: true }).click();
    await support.getByLabel("Email address").fill("admin@e2e.test");
    await support
      .getByLabel("Password", { exact: true })
      .fill("Local-test-password-123");
    await support.getByRole("button", { name: "Sign in with email" }).click();
    await expect(support).toHaveURL("/admin");
    await support.goto(`/admin/support/${conversationId}`);
    // Send works only once the chat has reached the store (on a phone the connection shows in the
    // chat's own bar only when it drops, so there is no "Connected" pill to wait for)
    await page
      .getByLabel("Your message", { exact: true })
      .fill("Can you help with my grocery list?");
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(
      support.getByText("Can you help with my grocery list?", { exact: true }),
    ).toBeVisible();
    await support.getByLabel("Internal note", { exact: true }).check();
    await support
      .getByLabel("Your message", { exact: true })
      .fill("Internal follow-up, customers must not see this");
    await support.getByRole("button", { name: "Send", exact: true }).click();
    await expect(
      support.getByText("Internal follow-up, customers must not see this", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Internal follow-up, customers must not see this", {
        exact: true,
      }),
    ).toHaveCount(0);
    await support.getByLabel("Internal note", { exact: true }).uncheck();
    await support
      .getByLabel("Your message", { exact: true })
      .fill("Of course. Tell us what you need.");
    await support.getByRole("button", { name: "Send", exact: true }).click();
    await expect(
      page.getByText("Of course. Tell us what you need.", { exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

/** Opt-in screenshots of states a page crawl never reaches (an open sheet or menu): set SHOT_DIR. */
async function shot(page: import("@playwright/test").Page, name: string) {
  if (process.env.SHOT_DIR)
    await page.screenshot({ path: `${process.env.SHOT_DIR}/${test.info().project.name}-${name}.png` });
}

/** Fills the email sign-in form on the page already showing it. */
async function emailSignIn(page: import("@playwright/test").Page, email: string) {
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Local-test-password-123");
  await page.getByRole("button", { name: "Sign in with email" }).click();
}

test("a board saves things and friends join it", async ({ page, browser }) => {
  await page.goto("/login");
  await emailSignIn(page, "planner@e2e.test");
  await page.waitForURL((url) => url.pathname !== "/login");
  // Save → "Save to…" → a new board, right from the product page
  await page.goto("/products/everyday-basmati-rice");
  await page.locator("summary", { hasText: "Save" }).click();
  await page.getByLabel("New board").fill("Diwali gifts");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved to the board.")).toBeVisible();
  await shot(page, "save-to-board");
  await page.goto("/account/wishlist");
  // "Saved" is called the Wishlist everywhere now
  await expect(page.getByRole("link", { name: /All wishlist items/ })).toContainText("1 item");
  await page.getByRole("link", { name: /Diwali gifts/ }).click();
  await expect(page.getByRole("heading", { name: "Diwali gifts", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const invite = new URL(await page.getByLabel("Link", { exact: true }).inputValue()).pathname;
  await shot(page, "board-invite");

  // a neighbour opens it signed out, signs in, lands back on it and joins
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3002",
    viewport: page.viewportSize()!,
  });
  const friend = await context.newPage();
  try {
    await friend.goto(invite);
    await friend.getByRole("link", { name: "Sign in to join" }).click();
    await emailSignIn(friend, "friend@e2e.test");
    await expect(friend).toHaveURL(invite);
    await friend.getByRole("button", { name: "Join this board" }).click();
    await expect(friend.getByRole("heading", { name: "Diwali gifts", level: 1 })).toBeVisible();
    await friend.getByRole("button", { name: "Increase quantity" }).click();
    await expect(friend.locator(".board-item output")).toHaveText("2");
  } finally {
    await context.close();
  }

  // the owner sees the change and who joined
  await page.reload();
  await expect(page.locator(".board-item output")).toHaveText("2");
  await expect(page.getByText(/You, Fictional/)).toBeVisible();
  // "Buy this board" fills the basket and goes straight to checkout
  await page.getByRole("button", { name: /Buy this board/ }).click();
  await expect(page).toHaveURL(/\/checkout$/);
});

test("a second basket is filled from a product page and ordered", async ({ page }) => {
  await page.goto("/login");
  await emailSignIn(page, "planner@e2e.test");
  await page.waitForURL((url) => url.pathname !== "/login");
  await page.goto("/products/everyday-basmati-rice");
  await page.locator("summary", { hasText: "Add to a different basket" }).click();
  await page.getByLabel("New basket").fill("Family monthly");
  await page.getByRole("button", { name: "Create & add" }).click();
  await expect(page.getByText("Added to Family monthly.")).toBeVisible();
  await page.goto("/cart");
  const pills = page.getByRole("navigation", { name: "Your baskets" });
  await expect(pills.getByRole("link", { name: /My basket/ })).toHaveAttribute("aria-current", "page");
  await pills.getByRole("link", { name: /Family monthly/ }).click();
  await expect(page.locator(".basket-line")).toHaveCount(1);
  // sharing: one switch decides whether the link lets people edit
  await page.getByRole("button", { name: "Share this basket" }).click();
  const toggle = page.getByRole("switch", { name: /People with the link can add and change things/ });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await shot(page, "basket-share");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Order Family monthly" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
});

test("a family: start it, add a child, and a partner joins with the one-time link", async ({ page, browser }) => {
  await page.goto("/login");
  await emailSignIn(page, "parent@e2e.test");
  await page.waitForURL((url) => url.pathname !== "/login");
  await page.goto("/account");
  // the tile on the account page (phones also have a Family tab in the bottom bar)
  await page.locator("main").getByRole("link", { name: /^Family/ }).click();
  await page.getByLabel("Family name").fill("Sharma family");
  await page.getByRole("button", { name: "Start the family" }).click();
  await expect(page.getByRole("heading", { name: "Sharma family", level: 1 })).toBeVisible();
  // with no children yet, the add-child form is already open
  await page.getByLabel("Name", { exact: true }).fill("Aarav");
  await page.getByLabel("School").fill("St. Mary's");
  await page.getByLabel("Class").selectOption("5");
  await page.getByRole("button", { name: "Add child" }).click();
  await expect(page.getByText("Class 5 · St. Mary's")).toBeVisible();
  await page.getByRole("button", { name: "Invite someone to the family" }).click();
  const invite = new URL(await page.getByLabel("Link", { exact: true }).inputValue()).pathname;
  await shot(page, "family-invite");
  await page.keyboard.press("Escape");

  // the partner opens it signed out, signs in, lands back on it and joins
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3002", viewport: page.viewportSize()! });
  const partner = await context.newPage();
  try {
    await partner.goto(invite);
    await expect(partner.getByText("What joining shares")).toBeVisible();
    await partner.getByRole("link", { name: "Sign in to join" }).click();
    await emailSignIn(partner, "partner@e2e.test");
    await expect(partner).toHaveURL(invite);
    await partner.getByRole("button", { name: /Join .Sharma family./ }).click();
    await expect(partner).toHaveURL(/\/account\/family$/);
    await expect(partner.getByText("Class 5 · St. Mary's")).toBeVisible();
    // one link, one person: it no longer opens, and says so
    await partner.goto(invite);
    await expect(partner.getByRole("heading", { name: "This invite link no longer works" })).toBeVisible();
  } finally {
    await context.close();
  }

  await page.reload();
  await expect(page.getByText(/You and Fictional/)).toBeVisible();

  // the store builds Aarav's class list on a board and publishes it as a kit; both parents are told
  const staff = await browser.newContext({ baseURL: "http://127.0.0.1:3002", viewport: page.viewportSize()! });
  const desk = await staff.newPage();
  try {
    await desk.goto("/login");
    await emailSignIn(desk, "owner@e2e.test");
    await desk.waitForURL((url) => url.pathname !== "/login");
    await desk.goto("/products/everyday-basmati-rice");
    await desk.locator("summary", { hasText: "Save" }).click();
    await desk.getByLabel("New board").fill("St. Mary's Class 5");
    await desk.getByRole("button", { name: "Save", exact: true }).click();
    await expect(desk.getByText("Saved to the board.")).toBeVisible();
    await desk.goto("/admin/kits");
    const add = desk.locator("details.create-staff");
    await add.locator("summary").click();
    await add.getByLabel("School", { exact: true }).fill("St. Mary's");
    await add.getByRole("combobox", { name: "Class", exact: true }).selectOption("5");
    await add.getByLabel(/Items from your board/).selectOption({ index: 1 });
    await add.getByRole("button", { name: "Save as draft" }).click();
    await expect(desk).toHaveURL(/edit=/);
    await desk.getByRole("button", { name: "Publish this kit" }).click();
    await desk.getByRole("button", { name: /^Yes, / }).click();
    await expect(desk.getByText("Published. 2 parents were told.")).toBeVisible();
    await shot(desk, "school-kit-admin");
  } finally {
    await staff.close();
  }

  // one tap puts the kit in the basket and opens checkout with the order already for Aarav
  await page.reload();
  await shot(page, "family-hub");
  await page.getByRole("button", { name: /Buy the kit/ }).click();
  await expect(page).toHaveURL(/\/checkout\?for=/);
  await expect(page.getByLabel("Who is it for?").locator("option:checked")).toHaveText(/Aarav/);

  // the basket asks the same question with chips, and the answer travels to checkout
  await page.goto("/cart");
  const who = page.getByRole("navigation", { name: "Who is it for?" });
  await expect(who.getByRole("link", { name: "Me", exact: true })).toHaveAttribute("aria-current", "true");
  await who.getByRole("link", { name: /Aarav/ }).click();
  await expect(who.getByRole("link", { name: /Aarav/ })).toHaveAttribute("aria-current", "true");
  // the bill's button on desktop, the pinned pay bar on a phone
  await page.locator('main a[href^="/checkout"]:visible').first().click();
  await expect(page).toHaveURL(/\/checkout\?for=/);
  await expect(page.getByLabel("Who is it for?").locator("option:checked")).toHaveText(/Aarav/);
});
