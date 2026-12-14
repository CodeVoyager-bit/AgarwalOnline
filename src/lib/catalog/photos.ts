import { z } from "zod";

/**
 * A product's photos are one ordered list (`images`); the first is the cover that cards, search,
 * the basket and the shop's first picture use. `image` is kept equal to that first photo, so code
 * that reads the cover shows the right one. Pure, so pages, services and tests share it.
 */
export const MAX_PHOTOS = 10;

/** A photo uploaded to the shop itself: /media/<ms>-<uuid> (src/lib/evidence/disk.ts) or /api/evidence/<id>. */
export const OWN_PHOTO = /^\/(media\/\d{10,16}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|api\/evidence\/[a-f\d]{24})$/i;

/**
 * Where a product photo may come from: the shop's own uploads (/media/… on its own server, older ones
 * /api/evidence/…), or a photo address on the web.
 */
export const photoUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => OWN_PHOTO.test(value) || /^https:\/\/[^\s"'<>]+$/i.test(value), {
    message: "Use an uploaded photo or an https:// photo link.",
  });

/** Up to ten photo addresses, in order, each once. */
export const photoList = z
  .array(photoUrl)
  .max(MAX_PHOTOS, { message: `A product can have up to ${MAX_PHOTOS} photos.` })
  .transform((list) => [...new Set(list)]);

/**
 * A product's photos in the order shoppers see them: the cover first, then the rest, each once.
 * Products saved before photos had an order kept the newest upload as the cover and listed it
 * last, so the cover wins over the list's own first entry.
 */
export function orderedPhotos(product: { image?: string | null; images?: readonly string[] | null }): string[] {
  const list = (product.images ?? []).filter(Boolean);
  const cover = product.image || undefined;
  return cover ? [cover, ...list.filter((url) => url !== cover)] : [...new Set(list)];
}

/** The two fields to save for an ordered list: the list itself, and the cover kept in step. */
export function photoFields(images: readonly string[]) {
  return images.length ? { images: [...images], image: images[0] } : { images: [] as string[], image: undefined };
}

/** A product's videos come after its photos, never as the cover. Kept on the shop's own server only (src/lib/catalog/videos.ts). */
export const MAX_VIDEOS = 3;
export type ProductVideo = { src: string; poster: string };
export type GalleryItem = { kind: "photo"; src: string } | ({ kind: "video" } & ProductVideo) | { kind: "none" };

/**
 * What a product page's gallery shows, in order: the photos (the cover first), then the videos. A product
 * never opens on a video (the owner, 2026-12-14): with videos but no photo, the placeholder comes first.
 */
export function galleryItems(photos: readonly string[], videos: readonly ProductVideo[] = []): GalleryItem[] {
  const items: GalleryItem[] = [
    ...photos.map((src) => ({ kind: "photo" as const, src })),
    ...videos.map((video) => ({ kind: "video" as const, src: video.src, poster: video.poster })),
  ];
  return items[0]?.kind === "video" ? [{ kind: "none" }, ...items] : items;
}
