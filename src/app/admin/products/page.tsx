import { requirePage } from "@/lib/auth/session";
import { Category, InventoryItem, Product, ProductVariant } from "@/lib/db/models";
import { isLow } from "@/lib/inventory/low-stock";
import { Provider } from "@/lib/providers/models";
import { notDeleted } from "@/lib/catalog/deleted";
import { shared } from "@/lib/db/shop-cache";
import { ProductList, type ProductRow } from "./product-list";
export const metadata = { title: "Catalog", robots: { index: false } };

type ListedProduct = {
  _id: unknown;
  slug: string;
  name: { en: string; mr: string };
  brand?: string;
  image?: string;
  categoryId: unknown;
  categorySlug: string;
  providerId?: unknown;
  status: string;
  showToSchools?: boolean;
  showToCustomers?: boolean;
  aliases?: string[];
};
type Pack = { _id: unknown; productId: unknown; sku: string; pricePaise: number; mrpPaise: number };

export default async function Products() {
  await requirePage("catalog:write");
  // The whole list is sent once and searched in the browser (product-list.tsx): reloading the page for each
  // search used up the server's database connections (29 s pages, MongoWaitQueueTimeoutError, 2026-11-29).
  // The catalogue is kept five seconds; a change made on this server empties it at once.
  const [[categories, products, variants, providers], stock] = await Promise.all([
    shared(
      "staff-products",
      () =>
        Promise.all([
          Category.find({}).sort({ "name.en": 1 }).select("slug name").lean<{ _id: unknown; slug: string; name: { en: string } }[]>(),
          Product.find(notDeleted)
            .sort({ "name.en": 1 })
            .limit(5000)
            .select("slug name brand image categoryId categorySlug providerId status showToSchools showToCustomers aliases")
            .lean<ListedProduct[]>(),
          ProductVariant.find(notDeleted).limit(10000).select("productId sku pricePaise mrpPaise").lean<Pack[]>(),
          Provider.find({}).sort({ name: 1 }).select("name town").lean<{ _id: unknown; name: string; town: string }[]>(),
        ]),
      5,
    ),
    InventoryItem.find({}).limit(10000).select("variantId onHand reserved alertBelow").lean<{ variantId: unknown; onHand: number; reserved: number; alertBelow?: number }[]>(),
  ]);
  const available = new Map(stock.map((item) => [String(item.variantId), Math.max(0, item.onHand - item.reserved)]));
  const alertBelow = new Map(stock.map((item) => [String(item.variantId), item.alertBelow]));
  // looked up by id: searching every pack for every product grew with the square of the catalogue
  const packsOf = new Map<string, Pack[]>();
  for (const variant of variants) {
    const key = String(variant.productId);
    packsOf.set(key, [...(packsOf.get(key) ?? []), variant]);
  }
  const categoryOf = new Map(categories.map((category) => [String(category._id), category]));
  const providerNames = new Map(providers.map((provider) => [String(provider._id), provider.name]));
  // plain values only, and only what the list shows or searches
  const rows: ProductRow[] = products.map((product) => {
    const packs = packsOf.get(String(product._id)) ?? [];
    const category = categoryOf.get(String(product.categoryId));
    return {
      id: String(product._id),
      slug: product.slug,
      name: product.name.en,
      nameMr: product.name.mr,
      brand: product.brand ?? "",
      image: product.image ?? undefined,
      categorySlug: product.categorySlug,
      category: category && { slug: category.slug, name: category.name.en },
      providerId: product.providerId ? String(product.providerId) : "",
      providerName: product.providerId ? providerNames.get(String(product.providerId)) : undefined,
      status: product.status,
      showToSchools: product.showToSchools === true,
      showToCustomers: product.showToCustomers !== false,
      aliases: [...(product.aliases ?? [])],
      packs: packs.map((pack) => ({ sku: pack.sku, pricePaise: pack.pricePaise, mrpPaise: pack.mrpPaise })),
      available: packs.reduce((sum, pack) => sum + (available.get(String(pack._id)) ?? 0), 0),
      // running low when any of its packs is, by that pack's own alert level
      low: packs.some((pack) => isLow(available.get(String(pack._id)) ?? 0, alertBelow.get(String(pack._id)))),
    };
  });
  return (
    <ProductList
      rows={rows}
      categories={categories.map((category) => ({ slug: category.slug, name: category.name.en }))}
      providers={providers.map((provider) => ({ id: String(provider._id), name: provider.name, town: provider.town }))}
    />
  );
}
