import "server-only";
import { escapeRegex } from "@/lib/escape-regex";
import { Category, Product, ProductVariant, ServiceArea, User } from "./db/models";
import { Order } from "./commerce/models";
import { Promotion } from "./promotions/models";
import { Provider } from "./providers/models";
import { School } from "./schools/models";
import { SchoolKit } from "./family/models";
import { namedRecords, recordsMatching } from "./wholesale/outside";
import { ApprovalRequest } from "./governance/models";
import { pickedRole, type Role } from "./auth/permissions";
import { ORDER_NUMBER } from "./audit-details";
import { CUSTOMIZE_TITLES } from "@/app/super-admin/_settings/customize-sections";

/** A record an audit entry points at, by its name, with the staff page it lives on. */
export type AuditRecord = { name: string; kind: string; href?: string };
type Doc = { _id: unknown; [key: string]: unknown };

const ROLE_NAMES: Record<string, string> = {
  "super-admin": "Owner",
  tech: "Tech",
  admin: "Admin",
  counter: "Counter",
  delivery: "Delivery partner",
  customer: "Customer",
};
/** "Owner", "Delivery partner": the one role a person is shown by. */
export const roleName = (roles: unknown) => ROLE_NAMES[pickedRole((roles ?? []) as Role[]) ?? "customer"];

// settings an entry names by a word rather than an id, and where each is set
const SETTINGS: Record<string, AuditRecord> = {
  delivery: { kind: "Setting", name: "Delivery rules", href: "/super-admin#delivery-rules" },
  "large-stock-threshold": { kind: "Setting", name: "Stock changes that need approval", href: "/super-admin#stock-approval" },
  "low-stock-report": { kind: "Setting", name: "Low-stock email", href: "/super-admin#stock-report" },
  categories: { kind: "Setting", name: "Categories", href: "/admin/categories" },
  ...Object.fromEntries(
    Object.entries(CUSTOMIZE_TITLES).map(([section, name]) => [`shop-${section}`, { kind: "Setting", name, href: `/super-admin#${section}` }]),
  ),
};

const isId = (value: string) => /^[a-f\d]{24}$/i.test(value);
const english = (name: unknown) => (typeof name === "object" && name ? (name as { en?: string }).en : String(name ?? "")) || "";

/**
 * Names and pages for what a page of audit entries points at (their records, the people who acted, and the
 * ids and order numbers inside their details): one query per kind of record, never one per entry. An
 * approval request reads as the thing it asked to change.
 */
export async function auditRecords(keys: Iterable<string>): Promise<Map<string, AuditRecord>> {
  const all = [...new Set(keys)];
  const found = new Map<string, AuditRecord>(all.filter((key) => SETTINGS[key]).map((key) => [key, SETTINGS[key]]));
  const wanted = all.filter(isId);
  const numbers = all.filter((key) => ORDER_NUMBER.test(key));
  if (!wanted.length && !numbers.length) return found;
  const requests = await ApprovalRequest.find({ _id: { $in: wanted } }).select("kind targetId").lean<Doc[]>();
  const either = [...wanted, ...requests.map((request) => String(request.targetId))];
  const among = { _id: { $in: either } };
  const [products, packs, orders, people, offers, providers, schools, areas, categories, kits, wholesale] = await Promise.all([
    Product.find(among).select("name").lean<Doc[]>(),
    ProductVariant.find(among).select("label productId").populate("productId", "name").lean<Doc[]>(),
    Order.find({ $or: [among, { number: { $in: numbers } }] }).select("number").lean<Doc[]>(),
    User.find(among).select("name roles phone email").lean<Doc[]>(),
    Promotion.find(among).select("name").lean<Doc[]>(),
    Provider.find(among).select("name town").lean<Doc[]>(),
    School.find(among).select("name").lean<Doc[]>(),
    ServiceArea.find(among).select("name").lean<Doc[]>(),
    Category.find(among).select("name").lean<Doc[]>(),
    SchoolKit.find(among).select("school className year").lean<Doc[]>(),
    namedRecords(either),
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
  // an order number in an entry's details opens the order too
  orders.forEach((doc) => found.set(String(doc.number), found.get(String(doc._id))!));
  add(people, (doc) => {
    const staff = (doc.roles as string[] | undefined)?.some((role) => role !== "customer");
    return {
      kind: roleName(doc.roles),
      name: String(doc.name ?? "Someone"),
      // a team member opens in Staff & roles; a shopper is found by their phone in Customers
      href: staff
        ? `/super-admin/staff?edit=${doc._id}`
        : `/admin/customers?q=${encodeURIComponent(String(doc.phone ?? doc.name ?? ""))}`,
    };
  });
  add(offers, (doc) => ({ kind: "Offer", name: String(doc.name), href: `/super-admin/promotions?edit=${doc._id}` }));
  add(providers, (doc) => ({ kind: "Provider", name: `${doc.name}, ${doc.town}`, href: `/admin/providers?edit=${doc._id}#provider` }));
  add(schools, (doc) => ({ kind: "School", name: String(doc.name), href: `/super-admin/schools/${doc._id}` }));
  add(areas, (doc) => ({ kind: "Delivery area", name: String(doc.name), href: `/admin/pin-codes?q=${encodeURIComponent(String(doc.name))}` }));
  add(categories, (doc) => ({ kind: "Category", name: english(doc.name), href: `/admin/categories?edit=${doc._id}#edit` }));
  add(kits, (doc) => ({ kind: "School kit", name: `${doc.school} · Class ${doc.className} · ${doc.year}`, href: `/admin/kits?edit=${doc._id}#edit` }));
  for (const { id, ...record } of wholesale) found.set(id, record);
  for (const request of requests) {
    const target = found.get(String(request.targetId));
    found.set(String(request._id), {
      kind: "Approval request",
      name: target?.name ?? `A ${String(request.kind).replace(/-/g, " ")} request`,
      href: target?.href ?? `/super-admin/approvals?review=${request._id}`,
    });
  }
  return found;
}

/**
 * What a search box text can mean besides an action: a product (and so its packs), a pack, an order
 * number, a person, an offer, a provider, a school, a delivery area, a category or a wholesale record. Returns the ids the
 * trail's entries point at (approval requests for them included) and the people who took actions.
 */
export async function auditSearch(text: string) {
  const term = new RegExp(escapeRegex(text), "i");
  const named = { $or: [{ "name.en": term }, { "name.mr": term }] };
  const ids = (list: Doc[]) => list.map((doc) => String(doc._id));
  const [products, orders, people, offers, providers, schools, areas, categories, wholesale] = await Promise.all([
    Product.find(named).select("_id").limit(50).lean<Doc[]>(),
    Order.find({ number: term }).select("_id").limit(50).lean<Doc[]>(),
    User.find({ $or: [{ name: term }, { phone: term }, { email: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Promotion.find({ $or: [{ name: term }, { code: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Provider.find({ name: term }).select("_id").limit(50).lean<Doc[]>(),
    School.find({ name: term }).select("_id").limit(50).lean<Doc[]>(),
    ServiceArea.find({ $or: [{ name: term }, { pincodes: term }] }).select("_id").limit(50).lean<Doc[]>(),
    Category.find(named).select("_id").limit(50).lean<Doc[]>(),
    recordsMatching(term),
  ]);
  // every pack of a matching product, and packs whose own name or SKU matches
  const packs = await ProductVariant.find({ $or: [{ productId: { $in: ids(products) } }, { label: term }, { sku: term }] })
    .select("_id")
    .limit(300)
    .lean<Doc[]>();
  const targets = [...[products, orders, people, offers, providers, schools, areas, categories, packs].flatMap(ids), ...wholesale.map(String)];
  const requests = await ApprovalRequest.find({ targetId: { $in: targets } }).select("_id").limit(300).lean<Doc[]>();
  return { targets: [...targets, ...ids(requests)], people: ids(people) };
}
