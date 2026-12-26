import { z } from "zod";
import { connectDB } from "../db/connect";
import { InventoryItem, Product, ProductVariant, User } from "../db/models";
import { SystemSetting } from "../commerce/models";
import { objectId } from "../commerce/service";
import { assertPermission, hasPermission, type Role } from "../auth/permissions";
import { adjustStock } from "../governance/service";
import { setAlertLevel, setPackCost, setProductTax, setTallyName } from "../catalog/manage";
import { paiseFromRupees } from "../display";
import { headerPositions, parseCsv, toCsv } from "./csv";
import { notDeleted } from "../catalog/deleted";
import { HSN_RE, isGstRate, GST_RATES } from "../tax/gst";

/** The most rows one sheet may have (unchanged ones too, so the whole shop fits), and the largest file read. */
export const MAX_ROWS = 2000;
export const MAX_BYTES = 200 * 1024;

export type ImportRow = {
  /** The row's line in the sheet, counting the header as line 1. */
  line: number;
  sku: string;
  name?: string;
  label?: string;
  onHand?: number;
  delta?: number;
  after?: number;
  reason?: string;
  variantId?: string;
  /** New stock alert level, when the row changes it. */
  alertBelow?: number;
  /** New purchase price, when an owner's row changes it. */
  costPaise?: number;
  /** New name in Tally, when an owner's row changes it. */
  tallyName?: string;
  /** New HSN code or GST rate for the pack's product, when an owner's row changes one. */
  productId?: string;
  hsnCode?: string;
  gstRatePercent?: number;
  /** apply: changes at once · approval: waits for an owner · same: nothing to change · error: see message */
  outcome: "apply" | "approval" | "same" | "error";
  message?: string;
};
export type ImportPlan = { rows: ImportRow[]; problem?: string };

/** Checks the person may change stock; says whether they're an owner (who alone sees purchase prices). */
async function actor(actorId: string) {
  await connectDB();
  const user = await User.findOne({ _id: objectId.parse(actorId), active: true }).select("roles");
  if (!user) throw Error("UNAUTHENTICATED");
  assertPermission(user.roles as Role[], "inventory:adjust");
  return { owner: hasPermission(user.roles as Role[], "settings:write") };
}

/** The current stock as a sheet to fill in: a Count (what's on the shelf now) or a Change for each pack. */
export async function stockSheet(actorId: string) {
  const { owner } = await actor(actorId);
  const [variants, products, stock] = await Promise.all([
    ProductVariant.find(notDeleted)
      .sort({ sku: 1 })
      .select(`sku label productId active${owner ? " tallyName +costPaise" : ""}`)
      .lean<{ _id: unknown; sku: string; label: string; productId: unknown; active?: boolean; costPaise?: number; tallyName?: string }[]>(),
    Product.find({}).select("name hsnCode gstRatePercent").lean<SheetProduct[]>(),
    InventoryItem.find({}).select("variantId onHand alertBelow").lean<{ variantId: unknown; onHand: number; alertBelow?: number }[]>(),
  ]);
  const byProduct = new Map(products.map((p) => [String(p._id), p]));
  const byPack = new Map(stock.map((s) => [String(s.variantId), s]));
  // alert_below and, for owners, the columns after it come filled in: change them where needed
  return toCsv([
    ["sku", "product", "pack", "on_shelf", "count", "change", "reason", "alert_below", ...(owner ? ["purchase_price", "tally_name", "hsn", "gst"] : [])],
    ...variants.map((v) => [
      v.sku,
      byProduct.get(String(v.productId))?.name.en ?? "",
      v.label,
      byPack.get(String(v._id))?.onHand ?? 0,
      "",
      "",
      "",
      byPack.get(String(v._id))?.alertBelow ?? "",
      ...(owner
        ? [
            v.costPaise != null ? (v.costPaise / 100).toFixed(2) : "",
            v.tallyName ?? "",
            byProduct.get(String(v.productId))?.hsnCode ?? "",
            byProduct.get(String(v.productId))?.gstRatePercent ?? "",
          ]
        : []),
    ]),
  ]);
}

type SheetProduct = { _id: unknown; name: { en: string }; hsnCode?: string; gstRatePercent?: number };

/** HSN codes have an even number of digits; Excel drops the 0 in front of one like 0902, so it is put back. */
const hsnFrom = (text: string) => (/^\d+$/.test(text) && text.length % 2 ? `0${text}` : text);
const listOf = new Intl.ListFormat("en-IN", { type: "conjunction" });
const whole = (text: string) => (/^[+-]?\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);

/**
 * Reads a filled-in sheet against today's stock, row by row, without changing anything: what each
 * row would do, which changes wait for an owner (staff lowering a count, or a big change), and
 * which rows can't be used.
 */
export async function planStockImport(actorId: string, text: string, sharedReason = ""): Promise<ImportPlan> {
  const { owner } = await actor(actorId);
  if (text.length > MAX_BYTES) return { rows: [], problem: "That file is too big. Keep it under 200 KB (about 2,000 rows)." };
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], problem: "The sheet has no rows under its header." };
  const columns = headerPositions(table[0]);
  if (columns.sku === undefined) return { rows: [], problem: "The first row needs a “sku” column." };
  if ((["count", "change", "alert", "cost", "tally", "hsn", "gst"] as const).every((name) => columns[name] === undefined))
    return { rows: [], problem: "The first row needs a “count” or a “change” column." };
  const body = table.slice(1);
  if (body.length > MAX_ROWS) return { rows: [], problem: `One sheet can change up to ${MAX_ROWS} packs. Split it into smaller sheets.` };

  const skus = [...new Set(body.map((cells) => (cells[columns.sku!] ?? "").trim()).filter(Boolean))];
  const [variants, setting] = await Promise.all([
    // SKUs match whatever their case in the sheet
    ProductVariant.find({ sku: { $in: skus }, ...notDeleted })
      .collation({ locale: "en", strength: 2 })
      .select(`sku label productId${owner ? " tallyName +costPaise" : ""}`)
      .lean<{ _id: unknown; sku: string; label: string; productId: unknown; costPaise?: number; tallyName?: string }[]>(),
    SystemSetting.findOne({ key: "large-stock-threshold" }).lean<{ value?: unknown }>(),
  ]);
  const [products, stock] = await Promise.all([
    Product.find({ _id: { $in: variants.map((v) => v.productId) } }).select("name hsnCode gstRatePercent").lean<SheetProduct[]>(),
    InventoryItem.find({ variantId: { $in: variants.map((v) => v._id) } })
      .select("variantId onHand alertBelow")
      .lean<{ variantId: unknown; onHand: number; alertBelow?: number }[]>(),
  ]);
  const threshold = z.number().int().min(1).catch(100).parse(setting?.value ?? 100);
  const bySku = new Map(variants.map((v) => [v.sku.toLowerCase(), v]));
  const byProduct = new Map(products.map((p) => [String(p._id), p]));
  const byPack = new Map(stock.map((s) => [String(s.variantId), s]));
  const seen = new Set<string>();
  // the HSN code and GST rate belong to the product, so its packs' rows can't ask for two different new ones
  const newTax = new Map<string, { hsnCode?: string; gstRatePercent?: number }>();

  const rows = body.map((cells, index): ImportRow => {
    const line = index + 2;
    const sku = (cells[columns.sku!] ?? "").trim();
    const countText = columns.count === undefined ? "" : (cells[columns.count] ?? "").trim();
    const changeText = columns.change === undefined ? "" : (cells[columns.change] ?? "").trim();
    const reason = ((columns.reason === undefined ? "" : (cells[columns.reason] ?? "").trim()) || sharedReason.trim()).slice(0, 500);
    const alertText = columns.alert === undefined ? "" : (cells[columns.alert] ?? "").trim();
    const costText = columns.cost === undefined ? "" : (cells[columns.cost] ?? "").trim();
    // the sheet puts a ' before a name that starts like a formula; it isn't part of the name
    const tallyText = columns.tally === undefined ? "" : (cells[columns.tally] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    const hsnText = columns.hsn === undefined ? "" : hsnFrom((cells[columns.hsn] ?? "").trim());
    const gstText = columns.gst === undefined ? "" : (cells[columns.gst] ?? "").trim().replace(/\s*%$/, "");
    if (!sku) return { line, sku, outcome: "error", message: "No SKU." };
    if (!countText && !changeText && !alertText && !costText && !tallyText && !hsnText && !gstText) return { line, sku, outcome: "same", message: "Nothing filled in." };
    const variant = bySku.get(sku.toLowerCase());
    if (!variant) return { line, sku, outcome: "error", message: "No pack has this SKU." };
    const key = String(variant._id);
    if (seen.has(key)) return { line, sku, outcome: "error", message: "This SKU is already on an earlier row." };
    seen.add(key);
    const productId = String(variant.productId);
    const product = byProduct.get(productId);
    const name = product?.name.en;
    const record = byPack.get(key);
    const onHand = record?.onHand;
    const base = { line, sku: variant.sku, name, label: variant.label, variantId: key, onHand, reason };
    if (onHand === undefined) return { ...base, outcome: "error", message: "This pack has no stock record." };
    // the alert level and purchase price ride along with the row's stock change, or stand alone
    const alert = alertText ? whole(alertText) : undefined;
    if (alert !== undefined && (!Number.isFinite(alert) || alert < 0 || alert > 100000))
      return { ...base, outcome: "error", message: "Alert below must be a whole number, 0 or more." };
    if (costText && !owner) return { ...base, outcome: "error", message: "Only an owner can set purchase prices. Delete the purchase_price column." };
    const cost = costText ? paiseFromRupees(costText.replace(/[₹,\s]/g, "")) : undefined;
    if (cost !== undefined && (!Number.isFinite(cost) || cost < 0 || cost > 10_000_000))
      return { ...base, outcome: "error", message: "Purchase price must be an amount in rupees, like 6.50." };
    if ((tallyText || hsnText || gstText) && !owner)
      return { ...base, outcome: "error", message: "Only an owner can set Tally names, HSN codes and GST rates here. Delete those columns." };
    if (tallyText.length > 120) return { ...base, outcome: "error", message: "The Tally name can be at most 120 characters." };
    if (hsnText && !HSN_RE.test(hsnText)) return { ...base, outcome: "error", message: "HSN code is 4, 6 or 8 digits." };
    const gst = gstText ? Number(gstText) : undefined;
    if (gst !== undefined && !isGstRate(gst)) return { ...base, outcome: "error", message: `GST must be one of ${GST_RATES.join(", ")}.` };
    const tax = {
      ...(hsnText && hsnText !== product?.hsnCode ? { hsnCode: hsnText } : {}),
      ...(gst !== undefined && gst !== product?.gstRatePercent ? { gstRatePercent: gst } : {}),
    };
    const asked = newTax.get(productId) ?? {};
    if ((tax.hsnCode && asked.hsnCode && tax.hsnCode !== asked.hsnCode) || (tax.gstRatePercent !== undefined && asked.gstRatePercent !== undefined && tax.gstRatePercent !== asked.gstRatePercent))
      return { ...base, outcome: "error", message: "An earlier row gives this product a different HSN code or GST rate. All its packs share one." };
    newTax.set(productId, { ...asked, ...tax });
    const extras = {
      ...(alert !== undefined && alert !== record?.alertBelow ? { alertBelow: alert } : {}),
      ...(cost !== undefined && cost !== variant.costPaise ? { costPaise: cost } : {}),
      ...(tallyText && tallyText !== variant.tallyName ? { tallyName: tallyText } : {}),
      ...(Object.keys(tax).length ? { productId, ...tax } : {}),
    };
    const also = [
      extras.alertBelow !== undefined && `alert below ${extras.alertBelow}`,
      extras.costPaise !== undefined && `purchase price ₹${(extras.costPaise / 100).toFixed(2)}`,
      extras.tallyName !== undefined && `Tally name “${extras.tallyName}”`,
      tax.hsnCode !== undefined && `HSN ${tax.hsnCode}`,
      tax.gstRatePercent !== undefined && `GST ${tax.gstRatePercent}%`,
    ].filter((part): part is string => Boolean(part));
    const sets = listOf.format(also);
    const note = also.length ? `Also sets ${sets}.` : undefined;
    if (!countText && !changeText)
      return also.length ? { ...base, ...extras, outcome: "apply", message: `Sets ${sets}.` } : { ...base, outcome: "same", message: "Already set." };
    if (countText && changeText) return { ...base, outcome: "error", message: "Fill Count or Change, not both." };
    const count = countText ? whole(countText) : NaN;
    const change = changeText ? whole(changeText) : NaN;
    if (countText && (!Number.isFinite(count) || count < 0)) return { ...base, outcome: "error", message: "Count must be a whole number, 0 or more." };
    if (changeText && !Number.isFinite(change)) return { ...base, outcome: "error", message: "Change must be a whole number, like 12 or -3." };
    const delta = countText ? count - onHand : change;
    if (Math.abs(delta) > 100000) return { ...base, outcome: "error", message: "That change is too large." };
    if (onHand + delta < 0) return { ...base, delta, outcome: "error", message: `Only ${onHand} on the shelf; it can’t go below 0.` };
    if (delta === 0)
      return also.length
        ? { ...base, ...extras, delta, after: onHand, outcome: "apply", message: `Already this many. Sets ${sets}.` }
        : { ...base, delta, after: onHand, outcome: "same", message: "Already this many." };
    if (reason.length < 5) return { ...base, delta, after: onHand + delta, outcome: "error", message: "Add a reason (5 letters or more), in the row or above the file." };
    return { ...base, ...extras, delta, after: onHand + delta, outcome: (delta < 0 || Math.abs(delta) >= threshold) && !owner ? "approval" : "apply", message: note };
  });
  return { rows };
}

export type ImportResult = { applied: number; waiting: number; failed: { line: number; sku: string; message: string }[] };

/**
 * Applies a sheet: each usable row through the same stock change as the Stock page, so what needs
 * an owner still waits for one and every change is in the audit trail. A row that fails doesn't stop
 * the rest. The sheet is read again first, so it's checked against stock as it is now.
 */
export async function applyStockImport(actorId: string, text: string, sharedReason = ""): Promise<ImportResult> {
  const plan = await planStockImport(actorId, text, sharedReason);
  if (plan.problem) throw Error(plan.problem);
  const result: ImportResult = { applied: 0, waiting: 0, failed: [] };
  for (const row of plan.rows) {
    if (row.outcome === "error") result.failed.push({ line: row.line, sku: row.sku, message: row.message ?? "Can’t be used." });
    if (row.outcome !== "apply" && row.outcome !== "approval") continue;
    try {
      if (row.alertBelow !== undefined) await setAlertLevel(actorId, { variantId: row.variantId, alertBelow: row.alertBelow });
      if (row.costPaise !== undefined) await setPackCost(actorId, { variantId: row.variantId, costPaise: row.costPaise });
      if (row.tallyName !== undefined) await setTallyName(actorId, { variantId: row.variantId, tallyName: row.tallyName });
      if (row.hsnCode !== undefined || row.gstRatePercent !== undefined)
        await setProductTax(actorId, { productId: row.productId, hsnCode: row.hsnCode, gstRatePercent: row.gstRatePercent });
      const { outcome } = row.delta ? await adjustStock(actorId, { variantId: row.variantId, delta: row.delta, reason: row.reason }) : { outcome: "applied" };
      if (outcome === "applied") result.applied += 1;
      else result.waiting += 1;
    } catch (error) {
      result.failed.push({
        line: row.line,
        sku: row.sku,
        message: error instanceof z.ZodError ? "A value isn’t valid." : error instanceof Error ? error.message : "Couldn’t be saved.",
      });
    }
  }
  return result;
}
