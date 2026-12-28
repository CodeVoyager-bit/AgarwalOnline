import { z } from "zod";
import { paiseFromRupees } from "../display";
import { plainMessage } from "../form-errors";
import { parseCsv } from "../inventory/csv";
import { WholesaleItem, WholesaleKhata, WholesaleShop } from "./models";
import { checkedItem, itemList, setAndUnset, type ItemInput } from "./items";
import { dueDate } from "./khata";
import { parseSlabs, slabsText } from "./rates";
import { phonesField, shopFields, shopList } from "./shops";
import { note, oid, Plain, together, worker } from "./staff";
import { UNITS } from "./words";

/**
 * Items and shops in and out of Excel, for the owner. The sheet that is downloaded is the one that comes back:
 * a row with an id changes that record, a row without one is new. Every row is checked and shown before
 * anything is saved, and then all of them are saved or none.
 */
export const SHEETS = ["items", "shops"] as const;
export type SheetKind = (typeof SHEETS)[number];
export type SheetRow = { line: number; name: string; outcome: "new" | "change" | "same" | "error"; says: string };
const MAX_ROWS = 3000;
const MAX_BYTES = 1024 * 1024;

const ITEM_HEAD = ["id", "name", "category", "unit", "pack_note", "mrp", "sets_of", "rates", "gst", "hsn", "tally_name", "short_code", "barcode", "cost", "lowest_rate", "available"] as const;
const SHOP_HEAD = ["id", "name", "owner", "mobile", "address", "town", "pin", "gstin", "udhaar_limit", "days", "discount", "old_balance"] as const;
const rupees = (paise?: number) => (paise == null ? "" : paise / 100);

export async function sheetOf(actorId: string, kind: SheetKind): Promise<(string | number)[][]> {
  await worker(actorId, "settings:write");
  if (kind === "items") {
    const items = await itemList({ owner: true });
    return [
      [...ITEM_HEAD],
      ...items.map((item) => [
        item.id, item.name, item.category ?? "", item.unit, item.unitNote ?? "", rupees(item.mrpPaise), item.step, slabsText(item.slabs),
        item.gstRatePercent ?? "", item.hsnCode ?? "", item.tallyName ?? "", item.shortCode ?? "", item.barcode ?? "", rupees(item.costPaise), rupees(item.lowestPaise), item.available ? "yes" : "no",
      ]),
    ];
  }
  const shops = await shopList();
  return [
    [...SHOP_HEAD],
    // old balances go in once, so the sheet shows the box empty; what a shop owes now is on its page
    ...shops.map((shop) => [
      shop.id, shop.name, shop.ownerName ?? "", shop.phones.join(" / "), shop.address ?? "", shop.town ?? "", shop.pin ?? "", shop.gstin ?? "",
      rupees(shop.creditLimitPaise), shop.creditDays, shop.discountPercent, "",
    ]),
  ];
}

const money = (label: string, text: string) => {
  if (!text) return undefined;
  const clean = text.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) throw new Plain(`${label}: “${text}” isn’t an amount.`);
  return paiseFromRupees(clean);
};
const whole = (label: string, text: string, blank: number) => {
  if (!text) return blank;
  if (!/^\d+$/.test(text)) throw new Plain(`${label}: “${text}” isn’t a whole number.`);
  return Number(text);
};
const say = (error: unknown) => {
  if (error instanceof z.ZodError) return plainMessage(error);
  if (error instanceof Error) return error.message;
  return "This row can’t be used.";
};
/** Blank and missing are the same thing when a row is compared with what is saved. */
const bare = (value: unknown) => JSON.stringify(value, (_key, inner) => (inner === null || inner === "" ? undefined : inner));

type Save = (session: import("mongoose").ClientSession) => Promise<unknown>;
type Planned = SheetRow & { save?: Save };

/** Reads the sheet and works out what each row would do. `save` stays on the server. */
async function plan(actor: Awaited<ReturnType<typeof worker>>, kind: SheetKind, text: string): Promise<Planned[]> {
  if (text.length > MAX_BYTES) throw new Plain("That file is too big. Keep it under 1 MB.");
  const [head, ...body] = parseCsv(text);
  const known: readonly string[] = kind === "items" ? ITEM_HEAD : SHOP_HEAD;
  const at = new Map((head ?? []).map((name, index) => [name.trim().toLowerCase().replace(/ /g, "_"), index]));
  if (!at.has("name")) throw new Plain("This doesn’t look like our sheet: it needs a column called “name”. Download the sheet, fill it in and save it as CSV.");
  if (!body.length) throw new Plain("The sheet has no rows under its headings.");
  if (body.length > MAX_ROWS) throw new Plain(`At most ${MAX_ROWS} rows at a time.`);
  const cellsOf = (row: string[]) => {
    // toCsv puts a ' before a cell Excel could run as a formula
    const cell = (name: string) => (at.has(name) ? (row[at.get(name)!] ?? "").trim().replace(/^'(?=[=+\-@])/, "") : "");
    return { cell, has: (name: string) => at.has(name) && known.includes(name) };
  };
  return kind === "items" ? planItems(actor, body, cellsOf) : planShops(actor, body, cellsOf);
}
type Reader = (row: string[]) => { cell: (name: string) => string; has: (name: string) => boolean };

async function planItems(actor: Awaited<ReturnType<typeof worker>>, body: string[][], read: Reader): Promise<Planned[]> {
  const items = await itemList({ owner: true });
  const byId = new Map(items.map((item) => [item.id, item]));
  const names = new Map(items.map((item) => [`${item.name} ${item.unitNote ?? ""}`.trim().toLowerCase(), item.id]));
  const codes = new Map(items.flatMap((item) => (item.shortCode ? [[item.shortCode, item.id] as const] : [])));
  const seen = new Set<string>();
  return body.map((row, index): Planned => {
    const { cell, has } = read(row);
    const line = index + 2;
    const name = cell("name");
    try {
      const id = cell("id");
      const now = id ? byId.get(id) : undefined;
      if (id && !now) throw new Plain("No item has this id. Leave the id empty for a new item.");
      if (id && seen.has(id)) throw new Plain("This item is in the sheet twice.");
      // a column left out of the sheet leaves what is saved as it is
      const keep = <T,>(column: string, value: () => T, saved: T | undefined): T | undefined => (has(column) ? value() : saved);
      const unit = cell("unit").toLowerCase();
      const known = UNITS.find((choice) => unit === choice.value || unit === choice.many || unit === choice.code.toLowerCase());
      if (unit && !known) throw new Plain(`Unit: “${unit}” isn’t one we know. Use ${UNITS.map((choice) => choice.value).join(", ")}.`);
      const input = {
        name,
        category: keep("category", () => cell("category"), now?.category),
        unit: known?.value ?? now?.unit ?? "piece",
        unitNote: keep("pack_note", () => cell("pack_note"), now?.unitNote),
        mrpPaise: keep("mrp", () => money("MRP", cell("mrp")), now?.mrpPaise),
        step: keep("sets_of", () => whole("sets_of", cell("sets_of"), 1), now?.step) ?? 1,
        slabs: keep("rates", () => parseSlabs(/^₹?\s*\d+(\.\d{1,2})?$/.test(cell("rates")) ? `1@${cell("rates")}` : cell("rates")), now?.slabs) ?? [],
        gstRatePercent: keep("gst", () => cell("gst").replace(/%$/, ""), now?.gstRatePercent as never),
        hsnCode: keep("hsn", () => cell("hsn"), now?.hsnCode),
        tallyName: keep("tally_name", () => cell("tally_name"), now?.tallyName),
        shortCode: keep("short_code", () => cell("short_code"), now?.shortCode),
        barcode: keep("barcode", () => cell("barcode"), now?.barcode),
        costPaise: keep("cost", () => money("cost", cell("cost")), now?.costPaise),
        lowestPaise: keep("lowest_rate", () => money("lowest_rate", cell("lowest_rate")), now?.lowestPaise),
        photo: now?.photo,
      };
      const item: ItemInput = checkedItem(input);
      const available = has("available") ? !/^(no|n|0|false)$/i.test(cell("available")) : (now?.available ?? true);
      const key = `${item.name} ${item.unitNote ?? ""}`.trim().toLowerCase();
      const twin = names.get(key);
      if (!id && twin) throw new Plain("An item with this name is already in the list. To change it, use the row with its id from a fresh download.");
      const owner = item.shortCode ? codes.get(item.shortCode) : undefined;
      if (owner && owner !== id) throw new Plain(`Short code ${item.shortCode} belongs to another item.`);
      if (item.shortCode) codes.set(item.shortCode, id || `row ${line}`);
      names.set(key, id || `row ${line}`);
      if (id) seen.add(id);
      if (!now)
        return {
          line, name, outcome: "new", says: item.slabs.length ? `Rate ${slabsText(item.slabs)}` : "No rate yet",
          save: (session) => WholesaleItem.create([{ ...item, available, test: actor.mode === "testing" || undefined, createdBy: oid(actor.id) }], { session }),
        };
      const before = checkedOld(now);
      const changed = (Object.keys(item) as (keyof ItemInput)[]).filter((field) => bare(item[field]) !== bare(before[field]));
      if (available !== now.available) changed.push("available" as never);
      if (!changed.length) return { line, name, outcome: "same", says: "No change" };
      const rates = bare(item.slabs) !== bare(before.slabs) ? `Rate ${slabsText(now.slabs) || "none"} → ${slabsText(item.slabs) || "none"}` : null;
      return {
        line, name, outcome: "change", says: [rates, changed.filter((field) => field !== "slabs").map((field) => WORDS[field] ?? field).join(", ")].filter(Boolean).join(" · "),
        save: (session) => WholesaleItem.updateOne({ _id: id }, setAndUnset({ ...item, available }), { session }),
      };
    } catch (error) {
      return { line, name: name || "(no name)", outcome: "error", says: say(error) };
    }
  });
}
const checkedOld = (item: Record<string, unknown>) => item as unknown as ItemInput;
const WORDS: Record<string, string> = {
  name: "Name", category: "Category", unit: "Unit", unitNote: "Pack note", mrpPaise: "MRP", step: "Sets of", gstRatePercent: "GST", hsnCode: "HSN", tallyName: "Name in Tally",
  shortCode: "Short code", barcode: "Barcode", costPaise: "Cost", lowestPaise: "Lowest rate", available: "Available",
  ownerName: "Owner", phones: "Mobile", address: "Address", town: "Town", pin: "PIN", gstin: "GSTIN", creditLimitPaise: "Udhaar limit", creditDays: "Days", discountPercent: "Discount",
};

async function planShops(actor: Awaited<ReturnType<typeof worker>>, body: string[][], read: Reader): Promise<Planned[]> {
  const shops = await shopList();
  const opened = new Set((await WholesaleKhata.distinct("shopId", { kind: "opening" })).map(String));
  const byId = new Map(shops.map((shop) => [shop.id, shop]));
  const phones = new Map(shops.flatMap((shop) => shop.phones.map((phone) => [phone, shop.id] as const)));
  const names = new Map(shops.map((shop) => [`${shop.name}|${shop.town ?? ""}`.toLowerCase(), shop.id]));
  const seen = new Set<string>();
  return body.map((row, index): Planned => {
    const { cell, has } = read(row);
    const line = index + 2;
    const name = cell("name");
    try {
      const id = cell("id");
      const now = id ? byId.get(id) : undefined;
      if (id && !now) throw new Plain("No shop has this id. Leave the id empty for a new shop.");
      if (id && seen.has(id)) throw new Plain("This shop is in the sheet twice.");
      const keep = <T,>(column: string, value: () => T, saved: T | undefined): T | undefined => (has(column) ? value() : saved);
      const fields = shopFields.parse({
        name,
        kind: now?.kind,
        ownerName: keep("owner", () => cell("owner"), now?.ownerName),
        address: keep("address", () => cell("address"), now?.address),
        town: keep("town", () => cell("town"), now?.town),
        pin: keep("pin", () => cell("pin"), now?.pin),
        gstin: keep("gstin", () => cell("gstin"), now?.gstin),
      });
      const numbers = phonesField.parse(keep("mobile", () => cell("mobile"), now?.phones.join(",")) ?? "");
      const terms = {
        creditLimitPaise: keep("udhaar_limit", () => money("udhaar_limit", cell("udhaar_limit")) ?? 0, now?.creditLimitPaise) ?? 0,
        creditDays: keep("days", () => whole("days", cell("days"), 0), now?.creditDays) ?? 0,
        discountPercent: keep("discount", () => Number(cell("discount").replace(/%$/, "") || 0), now?.discountPercent) ?? 0,
      };
      if (terms.creditLimitPaise && !terms.creditDays) throw new Plain("days: write how many days this shop gets to pay.");
      if (terms.creditDays > 120) throw new Plain("days: at most 120.");
      if (!(terms.discountPercent >= 0 && terms.discountPercent <= 50)) throw new Plain("discount: a percent from 0 to 50.");
      const old = money("old_balance", cell("old_balance")) ?? 0;
      if (old && now && opened.has(now.id)) throw new Plain("This shop’s old balance is already in. Correct it on the shop’s page.");
      for (const phone of numbers) if (phones.has(phone) && phones.get(phone) !== id) throw new Plain(`${phone} belongs to another shop. One number can be in only one shop.`);
      const key = `${fields.name}|${fields.town ?? ""}`.toLowerCase();
      if (!id && names.has(key)) throw new Plain("A shop with this name and town is already in the list.");
      for (const phone of numbers) phones.set(phone, id || `row ${line}`);
      names.set(key, id || `row ${line}`);
      if (id) seen.add(id);
      const openingFor = (shopId: unknown, test: boolean, session: Parameters<Save>[0]) =>
        WholesaleKhata.create(
          [{ shopId, kind: "opening", amountPaise: old, dueAt: dueDate(new Date(), terms.creditDays), note: "From the Excel sheet", by: oid(actor.id), byName: actor.name, test: test || undefined }],
          { session },
        );
      const oldWords = old ? `Old balance ₹${(old / 100).toLocaleString("en-IN")}` : null;
      if (!now)
        return {
          line, name, outcome: "new", says: [numbers[0], oldWords].filter(Boolean).join(" · ") || "No mobile number",
          save: async (session) => {
            const [shop] = await WholesaleShop.create([{ ...fields, ...(numbers.length ? { phones: numbers } : {}), ...terms, status: "approved", createdBy: oid(actor.id) }], { session });
            if (old) await openingFor(shop._id, actor.mode === "testing", session);
          },
        };
      const after = { ...fields, phones: numbers, ...terms };
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter((field) => bare(after[field]) !== bare(now[field]));
      if (!changed.length && !old) return { line, name, outcome: "same", says: "No change" };
      return {
        line, name, outcome: "change", says: [changed.map((field) => WORDS[field] ?? (field === "name" ? "Name" : field)).join(", "), oldWords].filter(Boolean).join(" · "),
        save: async (session) => {
          if (changed.length) await WholesaleShop.updateOne({ _id: id }, setAndUnset({ ...after, phones: numbers.length ? numbers : undefined }), { session });
          if (old) await openingFor(oid(id), actor.mode === "testing" || now.test, session);
        },
      };
    } catch (error) {
      return { line, name: name || "(no name)", outcome: "error", says: say(error) };
    }
  });
}

const input = z.object({ kind: z.enum(SHEETS), text: z.string() });
export async function previewSheet(actorId: string, data: unknown): Promise<SheetRow[]> {
  const { kind, text } = input.parse(data);
  const actor = await worker(actorId, "settings:write");
  return (await plan(actor, kind, text)).map(({ line, name, outcome, says }) => ({ line, name, outcome, says }));
}
/** Saves the rows that can be used, all together. Rows with a problem are left out, as the check showed. */
export async function applySheet(actorId: string, data: unknown) {
  const { kind, text } = input.parse(data);
  const actor = await worker(actorId, "settings:write");
  const rows = (await plan(actor, kind, text)).filter((row) => row.save);
  if (!rows.length) throw new Plain("Nothing in this sheet changes anything.");
  await together(async (session) => {
    // one after another: a transaction can't run two saves at once
    for (const row of rows) await row.save!(session);
    await note(actor.id, kind === "items" ? "item.import" : "shop.import", kind, { added: rows.filter((row) => row.outcome === "new").length, changed: rows.filter((row) => row.outcome === "change").length }, session);
  });
  return rows.length;
}
