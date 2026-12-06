// The home page's "Get the app" card, at desktop and phone width: it sits on the first screen, opens
// the Get the app page, and the Android app downloads from there whole. Inside the app (opened from the
// home screen or the Android app) it isn't offered.
import { statSync } from "node:fs";
import { test, expect } from "@playwright/test";

test("the Get the app card opens the app page, and the Android app downloads", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".opener").getByRole("link", { name: /Get the app/ });
  await expect(card).toBeInViewport();
  await card.click();
  await expect(page).toHaveURL("/app");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("home screen");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download the Android app (APK)" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("agarwal-online.apk");
  expect(statSync(await download.path()).size).toBe(statSync("public/downloads/agarwal-online.apk").size);
});

test("inside the app there is no Get the app card", async ({ page }) => {
  // the test browser can't be opened as an installed app (Chrome won't emulate display-mode), so this
  // checks the styles the page is served carry the rule that hides the card there
  await page.goto("/");
  const hidesInApp = await page.evaluate(() => {
    const all = (rules: CSSRuleList): CSSRule[] =>
      [...rules].flatMap((rule) => ("cssRules" in rule ? [rule, ...all((rule as CSSGroupingRule).cssRules)] : [rule]));
    const rules = [...document.styleSheets].flatMap((sheet) => {
      try {
        return all(sheet.cssRules);
      } catch {
        return [];
      }
    });
    return rules.some(
      (rule) =>
        rule instanceof CSSMediaRule &&
        /display-mode:\s*standalone/.test(rule.conditionText) &&
        [...rule.cssRules].some((inner) => inner instanceof CSSStyleRule && inner.selectorText === ".app-slot" && inner.style.display === "none"),
    );
  });
  expect(hidesInApp).toBe(true);
});
