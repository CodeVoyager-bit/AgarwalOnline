// A tapped page that never arrives: after a few seconds the shop says so and offers another try,
// then loads the page afresh by itself once, as people did by refreshing. Desktop and phone width.
// (The loading skeleton's own Try again, components/nav-progress.tsx StillLoading, works the same way;
// the dev server this runs on fetches pages only when tapped, so a stalled page leaves the old one up.)
import { test, expect } from "@playwright/test";

const TERMS = "/p/terms-and-conditions";

test("a page that doesn't come says so, then loads afresh by itself once", async ({ page }) => {
  // the app's own fetch of the next page never comes back; a full page load does
  await page.route(
    (url) => url.pathname === TERMS,
    (route) => (route.request().headers()["rsc"] ? new Promise<void>(() => {}) : route.continue()),
  );
  const terms = page.getByRole("heading", { level: 1, name: /Terms/ });
  const still = page.getByRole("status").filter({ hasText: "Taking longer than usual." });
  const tapTerms = async () => {
    await page.goto("/p");
    await page.locator("main").getByRole("link", { name: /Terms/ }).first().click();
  };

  await tapTerms();
  await expect(still).toBeVisible({ timeout: 8000 });
  // on top of the page, never wider than the screen
  const box = (await still.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${test.info().project.name}_still-loading.png` });
  // nobody refreshes: the page arrives
  await expect(terms).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(TERMS);
  await expect(still).toBeHidden();

  // stuck again within the minute: only the button, never a reload loop
  await tapTerms();
  await expect(still).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(9000);
  await expect(still).toBeVisible();
  await expect(terms).toBeHidden();
  // and the button does what a refresh does
  await still.getByRole("button", { name: "Try again" }).click();
  await expect(terms).toBeVisible({ timeout: 15_000 });
});
