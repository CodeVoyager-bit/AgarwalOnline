// A product page's photos, at desktop and phone width: the full-screen viewer that browses and zooms,
// nothing zooming under a mouse until it clicks, and a finger's swipe between photos.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import { Product } from "../../src/lib/db/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const out = process.env.SHOT_DIR;
// three plain pictures, so the test needs no network
const picture = (n: number, colour: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${colour}"/><text x="200" y="260" font-size="220" text-anchor="middle" fill="#fff" font-family="sans-serif">${n}</text></svg>`)}`;
const PHOTOS = [picture(1, "#1d4ed8"), picture(2, "#b91c1c"), picture(3, "#15803d")];
let slug = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  execFileSync("npx", ["tsx", "scripts/seed.ts", "--demo-accounts"], {
    env: {
      ...process.env,
      MONGODB_URI: uri,
      AUTH_SECRET: "e2e-local-only-secret-repeated-000000000",
      APP_ORIGIN: "http://127.0.0.1:3002",
      SEED_DEMO: "true",
      NODE_ENV: "test",
    },
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  const product = (await Product.findOne({ status: "published" }).sort({ createdAt: 1 }))!;
  slug = product.slug;
  await Product.updateOne({ _id: product._id }, { image: PHOTOS[0], images: PHOTOS });
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function shot(page: Page, name: string) {
  if (out) await page.screenshot({ path: `${out}/${test.info().project.name}_gallery-${name}.png` });
}
const open = async (page: Page) => {
  await page.goto(`/products/${slug}`);
  return page.locator("main .product-gallery");
};

test("a tap opens the photos full screen: arrows, keys and thumbnails browse, a tap zooms, Escape closes", async ({ page }) => {
  const gallery = await open(page);
  await expect(gallery.locator(".product-art img")).toHaveAttribute("src", /svg/);
  await expect(gallery.locator(".gallery-badge.count")).toHaveText("1 / 3");
  await shot(page, "page");

  const opener = gallery.getByRole("button", { name: "Enlarge photo (1 of 3)" });
  await opener.click();
  const viewer = page.locator("dialog.photo-viewer");
  await expect(viewer).toBeVisible();
  // its name says which photo it is on
  await expect(viewer).toHaveAccessibleName(/: 1 of 3$/);
  await expect(viewer.getByRole("button", { name: "Previous photo" })).toHaveCount(0);
  await shot(page, "viewer");

  await viewer.getByRole("button", { name: "Next photo" }).click();
  await expect(viewer.locator(".viewer-count")).toHaveText("2 / 3");
  await page.keyboard.press("ArrowRight");
  await expect(viewer.locator(".viewer-count")).toHaveText("3 / 3");
  await expect(viewer.getByRole("button", { name: "Next photo" })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Show product image 1" }).click();
  await expect(viewer.locator(".viewer-count")).toHaveText("1 / 3");

  // a tap on the photo zooms in: the frame becomes bigger than the screen, to drag around
  await viewer.locator(".viewer-canvas").click();
  await expect(viewer.locator(".viewer-canvas.zoomed")).toBeVisible();
  expect(await viewer.locator(".viewer-stage").evaluate((stage) => stage.scrollWidth > stage.clientWidth && stage.scrollHeight > stage.clientHeight)).toBe(true);
  await shot(page, "zoomed");
  await viewer.getByRole("button", { name: "Zoom out" }).click();
  await expect(viewer.locator(".viewer-canvas.zoomed")).toHaveCount(0);

  const results = await new AxeBuilder({ page }).include("dialog.photo-viewer").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([]);

  // the photo behind follows what was browsed, and focus goes back to the photo
  await viewer.getByRole("button", { name: "Next photo" }).click();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(gallery.locator(".gallery-badge.count")).toHaveText("2 / 3");
  await expect(gallery.getByRole("button", { name: "Enlarge photo (2 of 3)" })).toBeFocused();
});

test("a mouse over the photo zooms nothing: only a click opens it", async ({ page }) => {
  test.skip(test.info().project.name === "mobile", "a phone has no mouse");
  const gallery = await open(page);
  const art = gallery.locator(".product-art.large");
  const photo = art.locator("img");
  const box = (await art.boundingBox())!;
  // the owner found a magnifier that followed the mouse annoying (2026-12-14)
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.6);
  await page.waitForTimeout(400);
  await expect(photo).toHaveCSS("transform", "none");
  // one photo in the box, nothing laid over it to magnify
  await expect(art.locator("img")).toHaveCount(1);
  expect(await art.evaluate((box) => [...box.children].filter((child) => getComputedStyle(child).backgroundImage !== "none").length)).toBe(0);
  await expect(page.locator("dialog.photo-viewer")).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator("dialog.photo-viewer")).toBeVisible();
});

test("a swipe across the photo shows the next one, and isn't a tap", async ({ page }) => {
  test.skip(test.info().project.name !== "mobile", "a finger swipe");
  const gallery = await open(page);
  const art = gallery.locator(".product-art.large");
  const box = (await art.boundingBox())!;
  const y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  const swipe = async (from: number, to: number) => {
    const at = (share: number) => [{ x: box.x + box.width * share, y }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
    for (const step of [0.25, 0.5, 0.75, 1]) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + (to - from) * step) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(0.8, 0.2);
  await expect(gallery.locator(".gallery-badge.count")).toHaveText("2 / 3");
  await expect(art.locator("img")).toHaveAttribute("src", /fill%3D%22%23b91c1c/);
  await expect(page.locator("dialog.photo-viewer")).toHaveCount(0);
  await swipe(0.2, 0.8);
  await expect(gallery.locator(".gallery-badge.count")).toHaveText("1 / 3");
  // the first photo has nothing before it
  await swipe(0.2, 0.8);
  await expect(gallery.locator(".gallery-badge.count")).toHaveText("1 / 3");
  await shot(page, "swiped");
});
