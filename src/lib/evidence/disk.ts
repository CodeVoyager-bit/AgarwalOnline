import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/*
 * Photos kept on the shop's own server instead of Cloudinary (used when no Cloudinary keys are set).
 * Public photos (products, the developer's photo) are resized once, when uploaded, into the four widths
 * the pages ask for (images in next.config.ts) and served as files by /media/<name> (src/app/media),
 * with no database read and no monthly allowance to run out. Private ones (complaints, packing,
 * deliveries) keep only the original, behind /api/evidence/<id> and its sign-in check.
 *
 * On the server .local/uploads is a mounted volume (Dockerfile); without one every deploy loses them.
 */
export const UPLOADS = path.join(process.cwd(), ".local", "uploads");

/** The widths next.config.ts lists (images.imageSizes + deviceSizes), smallest first. */
export const PHOTO_WIDTHS = [320, 640, 1280, 1600] as const;

/** A stored file's name without its extension: `<ms>-<uuid>`. Public photos are served as /media/<base>. */
export const PUBLIC_NAME = /^\d{10,16}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const baseName = (storageKey: string) => storageKey.replace(/\.[a-z0-9]+$/i, "");
export const variantFile = (base: string, width: number) => path.join(UPLOADS, `${base}-${width}.webp`);

/** The smallest stored width at least as wide as asked for (the largest when asked for more). */
export function pickWidth(asked: number) {
  return PHOTO_WIDTHS.find((width) => width >= asked) ?? PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1];
}

/**
 * Saves the original and, for a public photo, its four WebP widths. Sharp turns the photo upright
 * from its camera tag and drops the rest of its metadata (the place it was taken among it), and a file
 * that isn't really an image fails here instead of being stored.
 */
export async function saveToDisk(storageKey: string, bytes: Buffer, resized: boolean) {
  await mkdir(UPLOADS, { recursive: true });
  if (resized) {
    const sharp = (await import("sharp")).default;
    const base = baseName(storageKey);
    try {
      for (const width of PHOTO_WIDTHS)
        await sharp(bytes, { failOn: "error" })
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(variantFile(base, width));
    } catch {
      await removeFromDisk(storageKey);
      throw Error("This photo couldn't be read. Please choose a JPG, PNG or WebP photo.");
    }
  }
  await writeFile(path.join(UPLOADS, storageKey), bytes, { flag: "wx" });
}

/** Deletes a stored photo and its widths; files already gone are fine. */
export async function removeFromDisk(storageKey: string) {
  const name = path.basename(storageKey);
  const base = baseName(name);
  await Promise.all(
    [path.join(UPLOADS, name), ...PHOTO_WIDTHS.map((width) => variantFile(base, width))].map(
      (file) => unlink(file).catch(() => undefined),
    ),
  );
}
