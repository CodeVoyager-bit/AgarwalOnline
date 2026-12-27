import { test, expect, type Page } from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../../src/lib/db/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const ASHA = { phone: "9000000035", email: "keep-login-asha@e2e.test", name: "Asha Visits" };
const BINA = { phone: "9000000036", email: "keep-login-bina@e2e.test", name: "Bina Visits" };
const phones = [ASHA.phone, BINA.phone];
const PASSWORD = "Local-test-password-123";
const DAY = 24 * 60 * 60 * 1000;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await User.deleteMany({ phone: { $in: phones } });
  for (const name of ["ratelimits", "authRateLimits"]) await mongoose.connection.collection(name).deleteMany({});
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  await User.create([ASHA, BINA].map((person) => ({ ...person, roles: ["customer"], passwordHash })));
});
test.afterAll(async () => {
  await User.deleteMany({ phone: { $in: phones } });
  await mongoose.disconnect();
});

const sessions = () => mongoose.connection.collection("authSessions");
const idOf = async (person: { phone: string }) => (await User.findOne({ phone: person.phone }))!._id;
const loginCookie = async (page: Page) => (await page.context().cookies()).find((cookie) => cookie.name === "ags_session");

async function signIn(page: Page, person: { email: string }) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(person.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await expect(page).toHaveURL("/");
}
async function expectSignedInAs(page: Page, person: { name: string }) {
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: `Hello, ${person.name}` })).toBeVisible();
}

test("a visit gives the login a fresh 30 days, on the phone as well as on the server", async ({ page }) => {
  await signIn(page, ASHA);
  const fresh = (await loginCookie(page))!;
  // the same login 28 days later: two days left, on both sides
  const soon = Date.now() + 2 * DAY;
  await page.context().addCookies([{ ...fresh, expires: soon / 1000 }]);
  await sessions().updateMany({ userId: await idOf(ASHA) }, { $set: { expiresAt: new Date(soon) } });

  await expectSignedInAs(page, ASHA);

  const [session] = await sessions().find({ userId: await idOf(ASHA) }).toArray();
  expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  const kept = (await loginCookie(page))!;
  // as long as a login made just now, and the same in every other way
  expect(Math.abs(kept.expires - fresh.expires)).toBeLessThan(5 * 60);
  expect(kept).toEqual({ ...fresh, expires: kept.expires });
});

test("a visitor who isn't signed in gets no login cookie", async ({ page }) => {
  const response = await page.goto("/");
  expect((await response!.headerValues("set-cookie")).join()).not.toContain("ags_session");
  expect(await loginCookie(page)).toBeUndefined();
});

test("someone who signs out stays out, and the next person to sign in is not mixed up with them", async ({ page }) => {
  await signIn(page, ASHA);
  await page.goto("/account");
  await page.locator("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  expect(await loginCookie(page)).toBeUndefined();

  // a login ended from elsewhere (a new password, say) while the phone still holds its cookie
  await signIn(page, ASHA);
  await sessions().deleteMany({ userId: await idOf(ASHA) });
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, BINA);
  await expectSignedInAs(page, BINA);
  await expectSignedInAs(page, BINA);
});

test("an account that is switched off is refused at its next page, however fresh its login", async ({ page }) => {
  await signIn(page, BINA);
  await expectSignedInAs(page, BINA);
  await User.updateOne({ phone: BINA.phone }, { active: false });
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
});
