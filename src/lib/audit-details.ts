import { formatIst, formatPrice } from "./display";

/**
 * One line of an audit entry's details, in the shop's words: a field that changed (before → after), or a
 * fact about the action (value). The trail stores details as whatever the action had to hand, often whole
 * records; this keeps what a person needs and says it plainly.
 */
export type AuditRow = { label: string; before?: string; after?: string; value?: string; links?: Partial<Record<Part, string>> };
type Part = "before" | "after" | "value";
/** A record an id or order number in the trail stands for: its name, and the staff page it opens. */
export type Named = { name: string; href?: string };

// bookkeeping every record has, which never helps anyone reading the trail
const NOISE = new Set(["_id", "__v", "id", "createdAt", "updatedAt"]);
// never shown, whatever the action stored
const SECRET = /password|secret|token|signature|otp|hash|^code$/i;
const LABELS: Record<string, string> = {
  label: "Pack name",
  maxQuantity: "Most in one order",
  active: "Switched on",
  pricePaise: "Price",
  mrpPaise: "MRP",
  costPaise: "Cost price",
  alertBelow: "Low-stock alert below",
  onHand: "In stock",
  reserved: "Held for orders",
  delta: "Stock change",
  sku: "SKU",
  number: "Order number",
  order: "Order",
  billNumber: "Bill number",
  pin: "PIN code",
  pincodes: "PIN codes",
  images: "Photos",
  synonyms: "Search words",
  previousRole: "Earlier role",
  riderId: "Rider",
  partnerId: "Delivery partner",
  userId: "Person",
  variantId: "Pack",
  productId: "Product",
  categoryId: "Category",
  requestId: "Request",
  feePaise: "Delivery fee",
  codLimitPaise: "Cash on delivery limit",
  codEnabled: "Cash on delivery",
  minimumSubtotalPaise: "Minimum order",
  freeThresholdPaise: "Free delivery from",
  cutoffHour: "Same-day cut-off hour",
  gstRate: "GST rate",
  hsn: "HSN code",
  hsnCode: "HSN code",
  gstRatePercent: "GST rate (%)",
  tallyName: "Name in Tally",
  mr: "Marathi",
  en: "English",
  schoolPricePaise: "School price",
  hour: "Hour (24-hour clock)",
};
/** Actions that store a bare before and after: the field it was, so it reads (and is priced) as that field. */
const BARE: Record<string, string> = {
  "variant.cost": "costPaise",
  "variant.tally-name": "tallyName",
  "variant.school-price": "schoolPricePaise",
  "inventory.alert-level": "alertBelow",
  "product.show": "status",
  "product.hide": "status",
  "product.photos.update": "images",
  "promotion.publish": "active",
  "promotion.pause": "active",
  "stock-report.schedule": "hour",
};

/** "maxQuantity" → "Max quantity", "costPaise" → "Cost", "schoolId" → "School". */
export function fieldLabel(key: string) {
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/(Paise|Id)$/, "")
    .replace(/[-_.]/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

type Names = (key: string) => Named | undefined;
type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain => Boolean(value) && typeof value === "object" && !Array.isArray(value);
// a name kept in English and Marathi reads as the English one
const isLocalized = (value: Plain) => Object.keys(value).every((key) => key === "en" || key === "mr") && "en" in value;

/** One value as a person would say it: money in rupees, yes/no, dates in IST, ids as the record's name. */
export function auditValue(key: string, value: unknown, names: Names): string {
  if (SECRET.test(key)) return "hidden";
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return /Paise$/.test(key) ? formatPrice(value) : value.toLocaleString("en-IN");
  if (typeof value === "string") {
    if (/^[a-f\d]{24}$/i.test(value)) return names(value)?.name ?? `record …${value.slice(-6)}`;
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) return formatIst(value);
    return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return "none";
    // photo addresses mean nothing read out: how many there are does
    if (key === "images") return `${value.length} ${value.length === 1 ? "photo" : "photos"}`;
    const shown = value.slice(0, 10).map((item) => {
      if (key === "fields" && typeof item === "string") return fieldLabel(item);
      if (!isPlain(item)) return auditValue(key, item, names);
      // a line of an order or kit: its name and how many
      const name = item.name ?? item.label ?? item.sku;
      if (name === undefined) return "1 entry";
      const title = auditValue("name", isPlain(name) && isLocalized(name) ? name.en : name, names);
      return item.quantity ? `${title} × ${item.quantity}` : title;
    });
    return value.length > 10 ? `${shown.join(", ")} and ${value.length - 10} more` : shown.join(", ");
  }
  if (isPlain(value) && isLocalized(value)) return auditValue(key, value.en, names);
  return "details";
}

/** Every leaf of a record, by its path ("billing" → "gstin"), so two versions can be compared field by field. */
function leaves(value: unknown, path: string[] = []): [string[], unknown][] {
  if (!isPlain(value) || isLocalized(value)) return [[path, value]];
  return Object.entries(value)
    .filter(([key]) => !NOISE.has(key))
    // a secret stays one leaf, so it is hidden whole rather than field by field
    .flatMap(([key, entry]): [string[], unknown][] => (SECRET.test(key) ? [[[...path, key], entry]] : leaves(entry, [...path, key])));
}
const labelOf = (path: string[]) => path.map(fieldLabel).join(" · ") || "Value";

/** A row from the raw parts it has: each said in words, and an id or order number linked to its page. */
function line(label: string, key: string, parts: Partial<Record<Part, unknown>>, names: Names): AuditRow {
  const row: AuditRow = { label };
  for (const part of Object.keys(parts) as Part[]) {
    const raw = parts[part];
    row[part] = auditValue(key, raw, names);
    const href = typeof raw === "string" && !SECRET.test(key) ? names(raw)?.href : undefined;
    if (href) row.links = { ...row.links, [part]: href };
  }
  return row;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The rows for an entry's details. With a before and an after, only what changed is listed (and how much
 * stayed the same); a list that changed says what was added and removed; anything else is a fact.
 */
export function auditRows(details: unknown, names: Names, action = ""): { rows: AuditRow[]; unchanged: number } {
  // ObjectIds and Dates become their id and ISO strings
  const plain = details === undefined ? undefined : JSON.parse(JSON.stringify(details));
  if (!isPlain(plain)) return plain === undefined ? { rows: [], unchanged: 0 } : { rows: [{ label: "Details", value: auditValue("details", plain, names) }], unchanged: 0 };
  const { before, after, ...facts } = plain;
  const rows: AuditRow[] = leaves(facts).map(([path, value]) => line(labelOf(path), path.at(-1) ?? "", { value }, names));
  let unchanged = 0;
  const bare = BARE[action];
  if (!bare && Array.isArray(before) && Array.isArray(after) && [...before, ...after].every((item) => !isPlain(item))) {
    const added = after.filter((item) => !before.some((old) => same(old, item)));
    const removed = before.filter((item) => !after.some((now) => same(now, item)));
    if (added.length) rows.push({ label: "Added", value: auditValue("", added, names) });
    if (removed.length) rows.push({ label: "Removed", value: auditValue("", removed, names) });
    if (!added.length && !removed.length) unchanged = after.length;
  } else if (isPlain(before) || isPlain(after)) {
    const old = new Map(leaves(before ?? {}).map(([path, value]) => [path.join("."), { path, value }]));
    const now = new Map(leaves(after ?? {}).map(([path, value]) => [path.join("."), { path, value }]));
    for (const key of new Set([...now.keys(), ...old.keys()])) {
      const was = old.get(key);
      const is = now.get(key);
      const path = (is ?? was)!.path;
      if (same(was?.value, is?.value)) unchanged += 1;
      else
        rows.push(
          line(
            labelOf(path),
            path.at(-1) ?? "",
            // a record made from nothing has no "before", one deleted no "after"
            { ...(before !== undefined ? { before: was?.value } : {}), ...(after !== undefined ? { after: is?.value } : {}) },
            names,
          ),
        );
    }
  } else if (before !== undefined || after !== undefined) {
    if (same(before, after)) unchanged = 1;
    else rows.push(line(bare ? fieldLabel(bare) : "Change", bare ?? "", { before, after }, names));
  }
  return { rows, unchanged };
}

/** An order number as the shop makes them: the owners' letters, the day, the count (AGS-20261214-00042, AGS-DEMO-008). */
export const ORDER_NUMBER = /^[A-Z]{2,6}-[A-Z\d]{3,8}-\d{3,5}$/;

/**
 * The ids and order numbers inside an entry's details (a rider, a pack, an order), so their names and pages
 * are looked up with the rest of the page's.
 */
export function auditDetailRefs(details: unknown): string[] {
  const text = details === undefined ? "" : JSON.stringify(details);
  return text.match(/"([a-f\d]{24}|[A-Z]{2,6}-[A-Z\d]{3,8}-\d{3,5})"/g)?.map((quoted) => quoted.slice(1, -1)) ?? [];
}
