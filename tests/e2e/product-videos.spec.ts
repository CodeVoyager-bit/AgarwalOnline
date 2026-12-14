// Product videos, at desktop and phone width: an owner adds one on Edit product, the shop shows it after the
// photos (never first), it streams in ranges, plays in the viewer without a zoom, and removing it deletes it.
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { Product, User } from "../../src/lib/db/models";

const uri = "mongodb://127.0.0.1:27028/ags_test_e2e?replicaSet=ags-local";
const PASSWORD = "Local-test-password-123";
const OWNER = "super-admin@demo.ags.test";
const out = process.env.SHOT_DIR;
const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#1d4ed8"/></svg>')}`;
let product = { id: "", slug: "" };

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
  await User.updateMany({ email: OWNER }, { passwordHash: await bcrypt.hash(PASSWORD, 12) });
});
test.beforeEach(async () => {
  // a fresh product with one photo and no videos for each width
  const found = (await Product.findOne({ status: "published" }).sort({ createdAt: 1 }).skip(test.info().project.name === "mobile" ? 1 : 0))!;
  await Product.updateOne({ _id: found._id }, { image: PHOTO, images: [PHOTO], videos: [] });
  product = { id: String(found._id), slug: found.slug };
});
test.afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Email address").fill(OWNER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in with email" }).click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
}

/** A two-second WebM recorded in the browser, so the test needs no video file. */
const recordClip = (page: Page) =>
  page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });
    const paint = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const stopped = new Promise((done) => (recorder.onstop = done));
    recorder.start();
    for (let frame = 0; frame < 30; frame++) {
      paint.fillStyle = frame % 2 ? "#b91c1c" : "#15803d";
      paint.fillRect(0, 0, 320, 240);
      await new Promise((done) => setTimeout(done, 66));
    }
    recorder.stop();
    await stopped;
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  });

test("an owner adds a video; the shop shows it after the photo, streams it and plays it; removing it deletes it", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/products/${product.id}`);
  const panel = page.locator("main #videos");
  await expect(panel.getByRole("heading", { name: "Videos" })).toBeVisible();
  const clip = await recordClip(page);
  await panel.locator('input[type="file"][accept^="video"]').setInputFiles({ name: "clip.webm", mimeType: "video/webm", buffer: Buffer.from(clip) });
  await expect(panel.getByText("Video added. It shows after the photos.")).toBeVisible({ timeout: 60_000 });
  const videos = panel.getByRole("list", { name: /^Videos of / });
  await expect(videos.getByRole("listitem")).toHaveCount(1);
  if (out) await panel.screenshot({ path: `${out}/${test.info().project.name}_videos-panel.png` });
  const stored = (await Product.findById(product.id).lean<{ videos: { src: string; poster: string }[] }>())!.videos;
  expect(stored).toHaveLength(1);
  expect(stored[0].src).toMatch(/^\/media\/\d+-[0-9a-f-]{36}\.webm$/);

  // the shop opens on the photo; the video comes after it
  await page.goto(`/products/${product.slug}`);
  const gallery = page.locator("main .product-gallery");
  await expect(gallery.locator(".product-art img.product-photo")).toBeVisible();
  await expect(gallery.locator(".product-art video")).toHaveCount(0);
  const thumbs = gallery.locator(".gallery-thumbs button");
  await expect(thumbs).toHaveCount(2);
  await expect(thumbs.nth(1)).toHaveAccessibleName("Show product video 1");
  await thumbs.nth(1).click();
  const player = gallery.locator(".product-art video.product-video");
  await expect(player).toHaveAttribute("src", stored[0].src);
  await expect(player).toHaveAttribute("poster", /\/media\/\d+-/);
  if (out) await page.screenshot({ path: `${out}/${test.info().project.name}_videos-shop.png` });

  // players fetch it in ranges
  const part = await page.request.get(stored[0].src, { headers: { Range: "bytes=0-99" } });
  expect(part.status()).toBe(206);
  expect(part.headers()["content-range"]).toMatch(/^bytes 0-99\/\d+$/);
  expect((await part.body()).length).toBe(100);
  expect(part.headers()["content-type"]).toBe("video/webm");

  // in the viewer it plays, with no zoom
  await thumbs.nth(0).click();
  await gallery.getByRole("button", { name: /^Enlarge photo/ }).click();
  const viewer = page.locator("dialog.photo-viewer");
  await viewer.getByRole("button", { name: "Next photo" }).click();
  await expect(viewer.locator("video.viewer-video")).toHaveAttribute("src", stored[0].src);
  await expect(viewer.getByRole("button", { name: /^Zoom/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // removing it takes it off the product and the server
  await page.goto(`/admin/products/${product.id}`);
  await panel.getByRole("button", { name: "Remove video 1" }).click();
  await page.getByRole("button", { name: /^Yes/ }).click();
  await expect(panel.getByRole("list", { name: /^Videos of / })).toHaveCount(0);
  expect((await Product.findById(product.id).lean<{ videos: unknown[] }>())!.videos).toHaveLength(0);
  expect((await page.request.get(stored[0].src)).status()).toBe(404);
});

test("a product with no photo can't take a video yet", async ({ page }) => {
  await Product.updateOne({ _id: product.id }, { $unset: { image: 1 }, images: [] });
  await signIn(page);
  await page.goto(`/admin/products/${product.id}`);
  const panel = page.locator("main #videos");
  await expect(panel.getByText("Add a photo first: a product opens on a photo, and its videos come after.")).toBeVisible();
  await expect(panel.locator('input[type="file"][accept^="video"]')).toBeDisabled();
});
