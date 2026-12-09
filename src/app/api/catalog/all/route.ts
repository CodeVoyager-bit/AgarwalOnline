import { createHash } from "node:crypto";
import { shopCatalogue } from "@/lib/catalog/queries";

export const dynamic = "force-dynamic";

const CACHE = "public, max-age=0, s-maxage=30, stale-while-revalidate=60";

/**
 * The whole shop for a shopper's phone, loaded once per visit (catalog-browser.tsx): every product on
 * sale with what a card, a search and a sort read, the shelves' names and the owner's synonyms.
 * 628 products (December 2026) are 460 KB, about 86 KB compressed, and it grows with the catalogue.
 * The CDN keeps a copy for 30 seconds, so a busy minute asks the database once; stock is that fresh,
 * and checkout counts it again before an order.
 *
 * It carries an ETag (a fingerprint of the content, with no clock in it), so a phone that already has
 * the current copy asks "still this one?" and gets a 304 with no body, instead of the 86 KB again.
 * The phone stamps its own time on what it loads, so the response holds no time of its own.
 */
export async function GET(request: Request) {
  const { items, aisles, synonyms } = await shopCatalogue();
  const json = JSON.stringify({
    aisles,
    synonyms,
    items: items.map((item) => ({
      id: item.id,
      slug: item.slug,
      name: item.name,
      brand: item.brand,
      image: item.image,
      categorySlug: item.categorySlug,
      alsoOn: item.alsoOn,
      aliases: item.aliases,
      bestseller: item.bestseller,
      createdAt: item.createdAt,
      rating: item.rating,
      reviewCount: item.reviewCount,
      ...(item.provider ? { provider: item.provider } : {}),
      variants: item.variants.map(({ id, label, pricePaise, mrpPaise, available, maxQuantity }) => ({
        id,
        label,
        pricePaise,
        mrpPaise,
        available,
        maxQuantity,
      })),
    })),
  });
  // weak: the CDN may compress the body, and a compressed copy isn't byte for byte the same one
  const etag = `W/"${createHash("sha1").update(json).digest("base64url").slice(0, 22)}"`;
  const held = (request.headers.get("if-none-match") ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""));
  if (held.includes(etag.replace(/^W\//, "")) || held.includes("*"))
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": CACHE } });
  return new Response(json, {
    headers: { "Content-Type": "application/json", ETag: etag, "Cache-Control": CACHE },
  });
}
