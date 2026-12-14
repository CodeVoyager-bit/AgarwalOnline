import { Order } from "@/lib/commerce/models";
import { notPrivate, shopperSees } from "@/lib/commerce/incognito";
import type { CatalogItem } from "./queries";

type Pack = { product: CatalogItem; variant: CatalogItem["variants"][number] };
export type AgainLine = Pack & { quantity: number };

/**
 * A past order's lines as they can be bought today: each as many as were ordered, held to what is on
 * the shelf and the per-order limit (what the basket would take). A line with none to give, or no
 * longer sold, is only counted in `missing`. Pure, so the card and its test share it.
 */
export function repeatLines(items: { variantId: unknown; quantity: number; orderedQuantity?: number }[], products: CatalogItem[]) {
  const packs = new Map<string, Pack>(products.flatMap((product) => product.variants.map((variant) => [variant.id, { product, variant }] as const)));
  const lines: AgainLine[] = [];
  let missing = 0;
  for (const item of items) {
    const pack = packs.get(String(item.variantId));
    // what they ordered, including anything packing found wasn't there (it may be back now)
    const quantity = pack ? Math.min(item.orderedQuantity ?? item.quantity, pack.variant.available, pack.variant.maxQuantity) : 0;
    if (pack && quantity >= 1) lines.push({ ...pack, quantity });
    else missing += 1;
  }
  return { lines, missing };
}

/**
 * The shopper's last order, for the home page's "Order again" card: the latest one that wasn't cancelled and
 * isn't a private one (src/lib/commerce/incognito.ts), or null when nothing in it can be bought now.
 * `products` is the shop's own list (catalog()), so hidden or deleted products never come back here.
 */
export async function orderAgain(customerId: string, products: CatalogItem[]) {
  const order = await Order.findOne({ customerId, ...notPrivate, ...shopperSees(), orderStatus: { $ne: "cancelled" } })
    .sort({ createdAt: -1 })
    .select("createdAt items.variantId items.quantity items.orderedQuantity")
    .lean<{ _id: unknown; createdAt: Date; items?: { variantId: unknown; quantity: number; orderedQuantity?: number }[] }>();
  if (!order) return null;
  const { lines, missing } = repeatLines(order.items ?? [], products);
  return lines.length ? { orderId: String(order._id), at: order.createdAt, lines, missing } : null;
}
