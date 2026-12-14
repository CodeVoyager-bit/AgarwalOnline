import { afterAll, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import config from "../next.config";

/*
 * Photos on the shop's own server (src/lib/evidence/disk.ts): resized once at upload into the widths
 * the pages ask for, so /media can send them as files.
 */
const dir = mkdtempSync(path.join(tmpdir(), "photos-"));
vi.spyOn(process, "cwd").mockReturnValue(dir);
const disk = await import("../src/lib/evidence/disk");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("photos kept on disk", () => {
  it("stores the widths next/image asks for, and nothing wider than the photo", async () => {
    expect([...disk.PHOTO_WIDTHS]).toEqual([...config.images!.imageSizes!, ...config.images!.deviceSizes!]);
    const photo = await sharp({ create: { width: 1000, height: 500, channels: 3, background: "#fc0" } }).jpeg().toBuffer();
    await disk.saveToDisk("1765700000000-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f21.jpg", photo, true);
    const base = "1765700000000-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f21";
    expect(disk.PUBLIC_NAME.test(base)).toBe(true);
    const widths = await Promise.all(disk.PHOTO_WIDTHS.map(async (w) => (await sharp(disk.variantFile(base, w)).metadata()).width));
    expect(widths).toEqual([320, 640, 1000, 1000]);
    expect(disk.pickWidth(56)).toBe(320);
    expect(disk.pickWidth(700)).toBe(1280);
    expect(disk.pickWidth(4000)).toBe(1600);
    await disk.removeFromDisk(`${base}.jpg`);
    expect(existsSync(path.join(disk.UPLOADS, `${base}.jpg`)) || existsSync(disk.variantFile(base, 320))).toBe(false);
  });

  it("refuses a file that isn't a picture, and leaves nothing behind", async () => {
    await expect(disk.saveToDisk("1765700000001-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f22.png", Buffer.from("not a photo"), true)).rejects.toThrow(
      "couldn't be read",
    );
    expect(existsSync(disk.variantFile("1765700000001-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f22", 320))).toBe(false);
  });

  it("keeps only the original of a private photo, so /media never finds it", async () => {
    await disk.saveToDisk("1765700000002-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f23.png", Buffer.from("bytes"), false);
    expect(existsSync(path.join(disk.UPLOADS, "1765700000002-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f23.png"))).toBe(true);
    expect(existsSync(disk.variantFile("1765700000002-0b8a6c1e-2f3d-4c5b-9a8e-7d6c5b4a3f23", 320))).toBe(false);
  });
});
