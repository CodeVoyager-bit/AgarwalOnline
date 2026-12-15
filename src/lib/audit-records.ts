import "server-only";
import { Category, Product, ProductVariant, ServiceArea, User } from "./db/models";
import { Order } from "./commerce/models";
import { Promotion } from "./promotions/models";
import { Provider } from "./providers/models";
import { School } from "./schools/models";
import { ApprovalRequest } from "./governance/models";

/** A record an audit entry points at, by its name, with the staff page it lives on. */
export type AuditRecord = { name: string; kind: string; href?: string };
type Doc = { _id: unknown; [key: string]: unknown };

const isId = (value: string) => /^[a-f\d]{24}$/i.test(value);
export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const english = (name: unknown) => (typeof name === "object" && name ? (name as { en?: string }).en : String(name ?? "")) || "";

/**
 * Names for the ids on a page of audit entries (their records, and ids inside their details): one query
 * per kind of record, never one per entry. An approval request reads as the thing it asked to change.
 */
export async function auditRecords(ids: Iterable<string>): Promise<Map<string, AuditRecord>> {
  const wanted = [...new Set([...ids].filter(isId))];
  const found = new Map<string, AuditRecord>();
  if (!wanted.length) return found;
  const requests = await ApprovalRequest.find({ _id: { $in: wanted } }).select("kind targetId").lean<Doc[]>();
  const all = [...wanted, ...requests.map((request) => String(request.targetId))];
  const among = { _id: { $in: all } };
  const [products, packs, orders, people, offers, providers, schools, areas, categories] = await Promise.all([
    Product.find(among).select("name").lean<Doc[]>(),
    ProductVariant.find(among).select("label productId").populate("productId", "name").lean<Doc[]>(),
    Order.find(among).select("number").lean<Doc[]>(),
    User.find(among).select("name roles").lean<Doc[]>(),
    Promotion.find(among).select("name").lean<Doc[]>(),
    Provider.find(among).select("name town").lean<Doc[]>(),
    School.find(among).select("name").lean<Doc[]>(),
    ServiceArea.find(among).select("name").lean<Doc[]>(),
    Category.find(among).select("name").lean<Doc[]>(),
  ]);
  const add = (list: Doc[], record: (doc: Doc) => AuditRecord) => list.forEach((doc) => found.set(String(doc._id), record(doc)));
  add(products, (doc) => ({ kind: "Product", name: english(doc.name), href: `/admin/products/${doc._id}` }));
  add(packs, (doc) => {
    const product = doc.productId as Doc | null;
    return {
      kind: "Pack",
      name: `${product ? english(product.name) : "A removed product"} · ${doc.label}`,
      href: product ? `/admin/products/${product._id}` : undefined,
    };
  });
  add(orders, (doc) => ({ kind: "Order", name: String(doc.number), href: `/admin/orders/${doc._id}` }));
  add(people, (doc) => ({
    kind: (doc.roles as string[] | undefined)?.some((role) => role !== "customer") ? "Staff" : "Customer",
    name: String(doc.name ?? "Someone"),
  }));
  add(offers, (doc) => ({ kind: "Offer", name: String(doc.name), href: `/super-admin/promotions?edit=${doc._id}` }));
  add(providers, (doc) => ({ kind: "Provider", name: `${doc.name}, ${doc.town}`, href: "/admin/providers" }));
  add(schools, (doc) => ({ kind: "School", name: String(doc.name), href: `/super-admin/schools/${doc._id}` }));
  add(areas, (doc) => ({ kind: "Delivery area", name: String(doc.name), href: "/admin/pin-codes" }));
  add(categories, (doc) => ({ kind: "Category", name: english(doc.name), href: "/admin/categories" }));
  for (const request of requests) {
    const target = found.get(String(request.targetId));
    found.set(String(request._id), {
      kind: "Approval request",
      name: target?.name ?? `A ${String(request.kind).replace(/-/g, " ")} request`,
      href: target?.href ?? "/super-admin/approvals",
    });
  }
  return found;
}

/**
 * What a search box text can mean besides an action: a product (and so its packs), a pack, an order
 * number, a person, an offer, a provider, a school, a delivery area or a category. Returns the ids the
 * trail's entries point at (approval requests for them included) and the people who took actions.
 */
export async function auditSearch(text: string) {
  const term = new RegExp(escapeRegex(text), "i");
  const named = { $or: [{ "name.en": term }, { "name.mr": term }] };
  const ids = (list: Doc[]) => list.map((doc) => String(doc._id));
  const [products, orders, people, offers, providers, schools, areas, categories] = await Promise.all([
    Product.find(named).select("_id").limit(50).lean<Doc[]>(),
    Order.find({ number: term }).select("_id").limit(50).lean<Doc[]>(),
    User.find({ $or: [{ name: term }, { phone: term }, { email: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Promotion.find({ $or: [{ name: term }, { code: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Provider.find({ name: term }).select("_id").limit(50).lean<Doc[]>(),
    School.find({ name: term }).select("_id").limit(50).lean<Doc[]>(),
    ServiceArea.find({ $or: [{ name: term }, { pincodes: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Category.find(named).select("_id").limit(50).lean<Doc[]>(),
  ]);
  // every pack of a matching product, and packs whose own name or SKU matches
  const packs = await ProductVariant.find({ $or: [{ productId: { $in: ids(products) } }, { label: term }, { sku: term }] })
    .select("_id")
    .limit(300)
    .lean<Doc[]>();
  const targets = [products, orders, people, offers, providers, schools, areas, categories, packs].flatMap(ids);
  const requests = await ApprovalRequest.find({ targetId: { $in: targets } }).select("_id").limit(300).lean<Doc[]>();
  return { targets: [...targets, ...ids(requests)], people: ids(people) };
}
