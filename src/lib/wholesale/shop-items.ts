import "server-only";
import { itemList, type Item } from "./items";
import { shopSlabs } from "./rates";
import { ratesOf } from "./shops";
import type { WholesaleViewer } from "./viewer";

/** An item as a shop sees it: its own rates, and never a cost, a limit, a tax code or how many there are. */
export type ShopItem = Pick<Item, "id" | "name" | "photo" | "category" | "unit" | "unitNote" | "mrpPaise" | "step" | "slabs" | "available">;

/** The list for whoever may see rates: a shop its own, staff the normal ones. */
export async function shopItems({ shop, buys }: Pick<WholesaleViewer, "shop" | "buys">): Promise<ShopItem[]> {
  const [items, own] = await Promise.all([itemList(), buys && shop ? ratesOf(shop.id) : ({} as Record<string, number>)]);
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    photo: item.photo,
    category: item.category,
    unit: item.unit,
    unitNote: item.unitNote,
    mrpPaise: item.mrpPaise,
    step: item.step,
    available: item.available,
    slabs: shopSlabs(item, { ownPaise: own[item.id], discountPercent: buys ? shop?.discountPercent : 0 }),
  }));
}
