import { z } from "zod";
import { connectDB } from "../db/connect";
import { Category, Product, ProductVariant } from "../db/models";
import { notDeleted } from "../catalog/deleted";
import { productImages } from "../catalog/images";
import { WholesaleItem } from "./models";
import { note, Plain, recordId, worker } from "./staff";

/**
 * Copying from Agarwal Online. It reads products and writes wholesale items, never the other way round: a copy is
 * a real copy, so changing or deleting one side leaves the other as it was. Cost and stock don't come across.
 */
export type CopySource = {
  category: string;
  products: { name: string; photo?: string; packs: { id: string; label: string; pricePaise: number; mrpPaise: number; copied: boolean }[] }[];
};
type ProductRow = { _id: unknown; slug: string; name: { en: string; mr?: string }; categorySlug: string; image?: string; gstRatePercent?: number; hsnCode?: string };
type PackRow = { _id: unknown; productId: unknown; label: string; pricePaise: number; mrpPaise: number; tallyName?: string };

async function readShop(packIds?: string[]) {
  await connectDB();
  const packs = await ProductVariant.find({ ...notDeleted, active: { $ne: false }, ...(packIds ? { _id: { $in: packIds } } : {}) })
    .select("productId label pricePaise mrpPaise tallyName")
    .sort({ pricePaise: 1 })
    .lean<PackRow[]>();
  const [products, categories] = await Promise.all([
    Product.find({ ...notDeleted, status: "published", ...(packIds ? { _id: { $in: packs.map((pack) => pack.productId) } } : {}) })
      .select("slug name categorySlug image gstRatePercent hsnCode")
      .sort({ "name.en": 1 })
      .lean<ProductRow[]>(),
    Category.find({}).select("slug name").lean<{ slug: string; name: { en: string } }[]>(),
  ]);
  return { packs, products, categories: new Map(categories.map((category) => [category.slug, category.name.en])) };
}
const photoOf = (product: ProductRow) => product.image ?? productImages[product.slug];

/** Every product on sale in Agarwal Online by section, its packs smallest price first, and which are copied already. */
export async function copySources(): Promise<CopySource[]> {
  const [{ packs, products, categories }, copied] = await Promise.all([
    readShop(),
    connectDB().then(() => WholesaleItem.distinct("copiedFrom")),
  ]);
  const done = new Set(copied.map(String));
  const byProduct = Map.groupBy(packs, (pack) => String(pack.productId));
  const rows = products.flatMap((product) => {
    const own = byProduct.get(String(product._id));
    return own
      ? [
          {
            category: categories.get(product.categorySlug) ?? "Other",
            name: product.name.en,
            photo: photoOf(product),
            packs: own.map((pack) => ({ id: String(pack._id), label: pack.label, pricePaise: pack.pricePaise, mrpPaise: pack.mrpPaise, copied: done.has(String(pack._id)) })),
          },
        ]
      : [];
  });
  return [...Map.groupBy(rows, (row) => row.category)]
    .map(([category, list]) => ({ category, products: list.map(({ name, photo, packs: own }) => ({ name, photo, packs: own })) }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

/** Copies the ticked packs, each with no rate or with the shop's price less a percent. What is copied already is skipped. */
export async function copyItems(actorId: string, input: unknown) {
  const actor = await worker(actorId, "settings:write");
  const { packIds, lessPercent } = z
    .object({
      packIds: z.array(recordId).min(1, "Tick at least one item to copy.").max(3000),
      /** null: leave the rate blank. */
      lessPercent: z.number({ error: "Enter how many percent less, like 15." }).min(0).max(90, "At most 90% less.").nullable(),
    })
    .parse(input);
  const [{ packs, products, categories }, done] = await Promise.all([
    readShop(packIds),
    WholesaleItem.distinct("copiedFrom", { copiedFrom: { $in: packIds } }).then((ids) => new Set(ids.map(String))),
  ]);
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const many = new Set(packs.filter((pack, index) => packs.some((other, at) => at !== index && String(other.productId) === String(pack.productId))).map((pack) => String(pack.productId)));
  const items = packs.flatMap((pack) => {
    const product = byId.get(String(pack.productId));
    if (!product || done.has(String(pack._id))) return [];
    // whole rupees read better on a rate list; under ₹10 the paise matter
    const less = lessPercent == null ? null : (pack.pricePaise * (100 - lessPercent)) / 100;
    const ratePaise = less == null ? null : Math.max(1, Math.min(pack.mrpPaise, less >= 1000 ? Math.round(less / 100) * 100 : Math.round(less)));
    const one = /^(1 )?(pc|pcs|piece|each|single|1)$/i.test(pack.label.trim());
    return [
      {
        name: product.name.en.slice(0, 120),
        ...(product.name.mr ? { nameMr: product.name.mr.slice(0, 120) } : {}),
        ...(photoOf(product) ? { photo: photoOf(product) } : {}),
        category: categories.get(product.categorySlug),
        unit: one ? "piece" : "packet",
        ...(one && !many.has(String(product._id)) ? {} : { unitNote: `(${pack.label})`.slice(0, 40) }),
        mrpPaise: pack.mrpPaise || undefined,
        step: 1,
        slabs: ratePaise ? [{ minQuantity: 1, pricePaise: ratePaise }] : [],
        gstRatePercent: product.gstRatePercent,
        hsnCode: product.hsnCode,
        tallyName: pack.tallyName?.slice(0, 100),
        copiedFrom: pack._id,
        test: actor.mode === "testing" || undefined,
        createdBy: actor.id,
      },
    ];
  });
  if (!items.length) throw new Plain("Those are in the wholesale list already.");
  // one that someone else copied a moment ago is refused by its unique index; the rest still go in
  const made = await WholesaleItem.insertMany(items, { ordered: false }).catch((error) => {
    if ((error as { code?: number }).code !== 11000) throw error;
    return (error as { insertedDocs?: unknown[] }).insertedDocs ?? [];
  });
  await note(actor.id, "item.copy", "items", { copied: made.length, skipped: packIds.length - made.length, lessPercent });
  return { copied: made.length, skipped: packIds.length - made.length };
}
