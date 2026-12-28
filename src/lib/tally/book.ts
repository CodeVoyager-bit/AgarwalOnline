import mongoose from "mongoose";
import { z } from "zod";
import { objectId } from "../commerce/service";
import { SystemSetting } from "../commerce/models";
import { connectDB } from "../db/connect";
import { AuditLog, Product, ProductVariant } from "../db/models";
import { tallyUser } from "./access";
import { tallyLists } from "./lists";
import { TallyRow } from "./models";
import { isCashGroup } from "./names";
import { tallySettings, type TallySettings } from "./settings";
import {
  allColumns,
  billKey,
  checkSheet,
  detailsKey,
  fromTemplate,
  isBlank,
  sheetSchema,
  starterSheets,
  TEMPLATES,
  type Entry,
  type EntryVoucher,
  type Row,
  type TallySheet,
  type TemplateKey,
} from "./sheets";

/* The portal's own sheets and their rows, in the database. What a row means is worked out in sheets.ts. */

const KEY = "tallySheets";
/** Every open row is on the page at once, to type in; more than this belongs in a file first. */
export const OPEN_ROWS = 1500;
export type SavedRow = { id: string; at: number; cells: Row };
type StoredRow = { _id: mongoose.Types.ObjectId; sheet: string; at: number; cells: Row; updatedAt: Date };
const waiting = { "tally.fileAt": { $exists: false } };

/** The sheets, in order. Until someone changes one they are the ready-made ones, with the ledgers already known. */
export async function tallySheets(settings?: TallySettings | null): Promise<TallySheet[]> {
  await connectDB();
  const saved = (await SystemSetting.findOne({ key: KEY }).lean<{ value?: { sheets?: unknown[] } }>())?.value?.sheets;
  return saved ? saved.map((sheet) => sheetSchema.parse(sheet)) : starterSheets((settings === undefined ? await tallySettings() : settings) ?? {});
}
async function changeSheets(actorId: string, action: string, target: string, change: (sheets: TallySheet[]) => TallySheet[]) {
  const starters = await tallySheets();
  await mongoose.connection.transaction(async (session) => {
    const saved = (await SystemSetting.findOne({ key: KEY }).session(session))?.value?.sheets as TallySheet[] | undefined;
    const sheets = change(saved ?? starters);
    if (sheets.length > 40) throw Error("Forty sheets is the most there can be. Remove one first.");
    await SystemSetting.updateOne({ key: KEY }, { $set: { value: { sheets } }, $inc: { version: 1 } }, { upsert: true, session });
    await AuditLog.create([{ actorId, action, target, details: { sheet: sheets.find((sheet) => sheet.id === target)?.name } }], { session });
  });
}

export async function addSheet(actorId: string, input: unknown) {
  await tallyUser(actorId);
  const { template, name } = z
    .object({ template: z.enum(Object.keys(TEMPLATES) as [TemplateKey, ...TemplateKey[]]), name: z.string().trim().min(1, "Give the sheet a name.").max(40, "A sheet’s name can be at most 40 characters.") })
    .parse(input);
  const [sheets, used] = await Promise.all([tallySheets(), TallyRow.distinct("sheet") as Promise<string[]>]);
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "sheet";
  // "new" is the page that makes one; an id a removed sheet had would bring that one's old entries back
  const taken = new Set(["new", ...used, ...sheets.map((sheet) => sheet.id)]);
  let id = base.length < 2 ? `${base}-sheet` : base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  const sheet = fromTemplate(template, id, name, (await tallySettings()) ?? {});
  await changeSheets(actorId, "tally.sheet-save", id, (all) => [...all, sheet]);
  return id;
}
export async function saveSheet(actorId: string, input: unknown) {
  await tallyUser(actorId);
  const sheet = sheetSchema.parse(input);
  await changeSheets(actorId, "tally.sheet-save", sheet.id, (all) => {
    if (!all.some((each) => each.id === sheet.id)) throw Error("This sheet has been removed.");
    return all.map((each) => (each.id === sheet.id ? sheet : each));
  });
}
export async function removeSheet(actorId: string, id: string) {
  await tallyUser(actorId);
  const open = await TallyRow.countDocuments({ sheet: id, ...waiting });
  if (open) throw Error(`This sheet still has ${open} ${open === 1 ? "row" : "rows"} that ${open === 1 ? "isn’t" : "aren’t"} in a file. Put them in a file or delete them first.`);
  await changeSheets(actorId, "tally.sheet-remove", id, (all) => all.filter((sheet) => sheet.id !== id));
}

const cellsSchema = z.record(z.string().max(20), z.string().max(500, "A cell can hold at most 500 characters."));
/** Only the sheet's own columns are kept, and nothing blank. */
const kept = (sheet: TallySheet, cells: Row): Row => {
  const known = new Set([...allColumns(sheet).map((column) => column.key), "guess"]);
  return Object.fromEntries(Object.entries(cells).filter(([key, value]) => known.has(key) && value.trim()));
};
async function sheetOf(id: string) {
  const sheet = (await tallySheets()).find((each) => each.id === id);
  if (!sheet) throw Error("This sheet has been removed.");
  return sheet;
}

/** Saves the rows that changed and deletes those taken out. A row already in a file is never touched. */
export async function saveRows(actorId: string, sheetId: string, input: unknown) {
  await tallyUser(actorId);
  const sheet = await sheetOf(sheetId);
  const data = z
    .object({ set: z.array(z.object({ id: objectId, at: z.number(), cells: cellsSchema })).max(OPEN_ROWS), remove: z.array(objectId).max(OPEN_ROWS) })
    .parse(input);
  const rows = data.set.map((row) => ({ ...row, cells: kept(sheet, row.cells) }));
  const remove = [...data.remove, ...rows.filter((row) => isBlank(row.cells)).map((row) => row.id)];
  const set = rows.filter((row) => !isBlank(row.cells));
  if (set.length) {
    const ids = set.map((row) => row.id);
    const others = await TallyRow.countDocuments({ sheet: sheetId, ...waiting, _id: { $nin: ids } });
    if (others + set.length > OPEN_ROWS) throw Error(`A sheet can have ${OPEN_ROWS.toLocaleString("en-IN")} rows open. Put the ready ones in a file first.`);
    try {
      await TallyRow.bulkWrite(
        set.map(({ id, at, cells }) => ({
          updateOne: { filter: { _id: new mongoose.Types.ObjectId(id), sheet: sheetId, ...waiting }, update: { $set: { at, cells, by: actorId } }, upsert: true },
        })),
        { ordered: false },
      );
    } catch (error) {
      // the row is there but not waiting any more, so saving it tried to make a second one
      if ((error as { code?: number }).code === 11000) throw Error("Some of these rows have just gone in a file. Refresh the page.");
      throw error;
    }
  }
  if (remove.length) await TallyRow.deleteMany({ _id: { $in: remove }, sheet: sheetId, ...waiting });
}

/**
 * Adds the rows of a bank statement or an Excel file, leaving out what the sheet has already, in a file or not:
 * statements overlap, and the same one gets uploaded twice. A line that is really there twice comes in twice.
 */
export async function addRows(actorId: string, sheetId: string, input: unknown) {
  await tallyUser(actorId);
  const sheet = await sheetOf(sheetId);
  const data = z
    .object({ rows: z.array(cellsSchema).min(1, "There are no rows to add.").max(OPEN_ROWS, `Add at most ${OPEN_ROWS.toLocaleString("en-IN")} rows at a time.`), heads: z.record(z.string().max(20), z.string().max(200)) })
    .parse(input);
  const rows = data.rows.map((cells) => kept(sheet, cells)).filter((cells) => !isBlank(cells));
  const bills = sheet.layout === "bill";
  const same = (cells: Row) =>
    (bills ? ["date", "party", "number"] : allColumns(sheet).map((column) => column.key).filter((key) => key !== "note" && !(sheet.layout === "bank" && key === "ledger")))
      .map((key) => (cells[key] ?? "").toLowerCase())
      .join("|");
  const found = await TallyRow.find({
    sheet: sheetId,
    ...(bills ? { "cells.number": { $in: rows.flatMap((cells) => cells.number ?? []) } } : { "cells.date": { $in: [...new Set(rows.flatMap((cells) => cells.date ?? []))] } }),
  })
    .select("cells")
    .lean<{ cells: Row }[]>();
  const have = new Map<string, number>();
  for (const { cells } of found) have.set(same(cells), (have.get(same(cells)) ?? 0) + 1);
  let keep = true;
  const added = rows.filter((cells) => {
    const left = have.get(same(cells)) ?? 0;
    if (bills) {
      // a bill that is here is left out whole, with the lines under it that don't repeat its number
      if (cells.date || cells.party || cells.number) keep = !cells.number || !left;
      return keep;
    }
    if (left) have.set(same(cells), left - 1);
    return !left;
  });
  const [last, open] = await Promise.all([
    TallyRow.findOne({ sheet: sheetId, ...waiting }).sort({ at: -1 }).select("at").lean<{ at: number }>(),
    TallyRow.countDocuments({ sheet: sheetId, ...waiting }),
  ]);
  if (open + added.length > OPEN_ROWS) throw Error(`A sheet can have ${OPEN_ROWS.toLocaleString("en-IN")} rows open. Put the ready ones in a file first.`);
  const saved = added.map((cells, index) => ({ _id: new mongoose.Types.ObjectId(), sheet: sheetId, at: (last?.at ?? 0) + index + 1, cells, by: actorId }));
  if (saved.length) await TallyRow.insertMany(saved);
  if (JSON.stringify(sheet.heads) !== JSON.stringify(data.heads))
    await changeSheets(actorId, "tally.sheet-save", sheetId, (all) => all.map((each) => (each.id === sheetId ? { ...each, heads: data.heads } : each)));
  return { rows: saved.map(({ _id, at, cells }): SavedRow => ({ id: String(_id), at, cells })), skipped: rows.length - added.length };
}

/** Every ledger the portal is told about somewhere: the website's, and the ones each sheet always uses. */
const setLedgers = (settings: TallySettings | null, sheets: TallySheet[]) =>
  [
    ...Object.entries(settings ?? {}).flatMap(([key, value]) => (key === "startDate" ? [] : [value])),
    ...sheets.flatMap((sheet) =>
      sheet.layout === "bank"
        ? [sheet.ledger, ...sheet.rules.map((rule) => rule.ledger)]
        : sheet.layout === "bill"
          ? [...Object.values(sheet.rates).flatMap((rate) => Object.values(rate)), sheet.roundOff]
          : sheet.layout === "simple"
            ? sheet.lines.map((line) => line.ledger)
            : [],
    ),
  ].filter((name): name is string => Boolean(name));

/** What checking a row needs to know besides the row: which ledgers are banks or cash, and the bills already in files. */
async function known(sheetIds: string[]) {
  const settings = await tallySettings();
  const [sheets, lists, sent] = await Promise.all([
    tallySheets(settings),
    tallyLists(),
    TallyRow.find({ sheet: { $in: sheetIds }, "tally.voucher.reference": { $exists: true } })
      .select("sheet tally.voucher.party tally.voucher.reference tally.voucher.date")
      .lean<{ sheet: string; tally: { voucher: EntryVoucher } }[]>(),
  ]);
  const cash = [
    ...lists.ledgers.filter((ledger) => isCashGroup(ledger.group)).map((ledger) => ledger.name),
    settings?.cash,
    settings?.bank,
    ...sheets.map((sheet) => (sheet.layout === "bank" ? sheet.ledger : "")),
  ].flatMap((name) => (name ? [name.toLowerCase()] : []));
  const given = (sheet: string) => sent.flatMap((row) => (row.sheet === sheet ? [billKey(row.tally.voucher.party, row.tally.voucher.reference!, row.tally.voucher.date)] : []));
  return { settings, sheets, lists, cash: [...new Set(cash)], given };
}

const openRows = (sheets: string[]) => TallyRow.find({ sheet: { $in: sheets }, ...waiting }).sort({ sheet: 1, at: 1, _id: 1 }).lean<StoredRow[]>();
/** Every sheet's waiting entries, checked. */
export async function openEntries() {
  const sheetIds = (await tallySheets()).map((sheet) => sheet.id);
  const [{ sheets, cash, given, lists, settings }, rows] = await Promise.all([known(sheetIds), openRows(sheetIds)]);
  const banks = new Set(cash);
  return {
    settings,
    lists,
    sheets: sheets.map((sheet) => {
      const own = rows.filter((row) => row.sheet === sheet.id);
      return { sheet, rows: own, entries: checkSheet(sheet, own.map((row) => row.cells), banks, new Set(given(sheet.id))) };
    }),
  };
}
export const readyEntries = (entries: Entry[]) => entries.filter((entry): entry is Entry & { voucher: EntryVoucher } => entry.voucher !== null);

/** One sheet with its open rows, and everything the grid needs to help while someone types. */
export async function openSheet(sheetId: string) {
  const [{ settings, sheets, lists, cash, given }, rows, used, packs, sent] = await Promise.all([
    known([sheetId]),
    openRows([sheetId]),
    TallyRow.find({ sheet: sheetId }).sort({ _id: -1 }).limit(3000).select("cells").lean<{ cells: Row }[]>(),
    ProductVariant.find({ tallyName: { $nin: [null, ""] } }).select("tallyName productId").lean<{ tallyName: string; productId: unknown }[]>(),
    TallyRow.countDocuments({ sheet: sheetId, "tally.voucher": { $exists: true } }),
  ]);
  const sheet = sheets.find((each) => each.id === sheetId);
  if (!sheet) return null;
  const rates = new Map(
    (await Product.find({ _id: { $in: packs.map((pack) => pack.productId) }, gstRatePercent: { $ne: null } }).select("gstRatePercent").lean<{ _id: unknown; gstRatePercent: number }[]>()).map(
      (product) => [String(product._id), String(product.gstRatePercent)],
    ),
  );
  // newest first, so the first one kept is the latest: which ledger these details had, and which rate this item had
  const before = new Map<string, string>();
  const itemGst = new Map<string, string>();
  const [ledgers, items] = [new Set<string>(), new Set<string>()];
  const kinds = allColumns(sheet).filter((column) => column.kind === "ledger" || column.kind === "item");
  for (const { cells } of used) {
    if (!cells.guess) {
      const key = detailsKey(cells.details);
      if (key && cells.ledger && !before.has(key)) before.set(key, cells.ledger);
      for (const { key: column, kind } of kinds) if (cells[column]) (kind === "item" ? items : ledgers).add(cells[column]);
    }
    if (cells.item && cells.gst && !itemGst.has(cells.item.toLowerCase())) itemGst.set(cells.item.toLowerCase(), cells.gst);
  }
  for (const pack of packs) {
    items.add(pack.tallyName);
    const rate = rates.get(String(pack.productId));
    if (rate && !itemGst.has(pack.tallyName.toLowerCase())) itemGst.set(pack.tallyName.toLowerCase(), rate);
  }
  // with Tally's own list here, it alone is offered: a name that isn't in it is probably a slip
  const names = (own: { name: string }[], others: Set<string>) => (own.length ? own.map((each) => each.name) : [...others].sort((a, b) => a.localeCompare(b)));
  return {
    /** When this was read, so the grid can tell a page the browser kept from a fresh one. */
    readAt: Date.now(),
    sheet,
    rows: rows.map((row): SavedRow => ({ id: String(row._id), at: row.at, cells: row.cells })),
    ledgers: names(lists.ledgers, new Set([...setLedgers(settings, sheets), ...ledgers])),
    items: names(lists.items, items),
    listed: { ledgers: lists.ledgers.length > 0, items: lists.items.length > 0 },
    cash,
    before: [...before],
    itemGst: [...itemGst],
    given: given(sheetId),
    sent,
  };
}
export type OpenSheet = NonNullable<Awaited<ReturnType<typeof openSheet>>>;

/** Ledger names to offer in the setup forms. */
export async function ledgerNames() {
  const settings = await tallySettings();
  const [sheets, lists] = await Promise.all([tallySheets(settings), tallyLists()]);
  return lists.ledgers.length ? lists.ledgers.map((ledger) => ledger.name) : [...new Set(setLedgers(settings, sheets))].sort((a, b) => a.localeCompare(b));
}

/** Stamps every ready entry of the chosen sheets with the file's time, all of them or none. */
export async function stampEntries(sheetIds: string[], fileAt: Date) {
  const open = await openEntries();
  const updates = open.sheets
    .filter(({ sheet }) => sheetIds.includes(sheet.id))
    .flatMap(({ rows, entries }) =>
      readyEntries(entries).flatMap((entry) =>
        entry.rows.map((place, index) => ({
          updateOne: {
            // a row someone changed, or put in another file, since it was read a moment ago
            filter: { _id: rows[place]._id, updatedAt: rows[place].updatedAt, ...waiting },
            update: { $set: { tally: { fileAt, ...(index ? {} : { voucher: entry.voucher }) } } },
          },
        })),
      ),
    );
  if (!updates.length) return 0;
  await mongoose.connection.transaction(async (session) => {
    const { modifiedCount } = await TallyRow.bulkWrite(updates, { session });
    if (modifiedCount !== updates.length) throw Error("Someone changed one of these entries just now. Try again.");
  });
  return updates.filter(({ updateOne }) => "voucher" in updateOne.update.$set.tally).length;
}

export type SentEntry = { id: string; sheet: string; fileAt: Date; voucher: EntryVoucher };
const asSent = (rows: { _id: unknown; sheet: string; tally: { fileAt: Date; voucher: EntryVoucher } }[]): SentEntry[] =>
  rows.map((row) => ({ id: String(row._id), sheet: row.sheet, ...row.tally }));
/** The entries in a file, as they went in it. */
export const entriesIn = async (fileAt: Date) =>
  asSent(await TallyRow.find({ "tally.fileAt": fileAt, "tally.voucher": { $exists: true } }).sort({ "tally.voucher.date": 1, sheet: 1, at: 1 }).lean());
/** A sheet's entries that are in files already, newest first, or those with the words asked for. */
export async function sentEntries(sheetId: string, q: string) {
  const words = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = { sheet: sheetId, "tally.voucher": { $exists: true }, ...(words && { $or: ["party", "narration", "number", "reference"].map((key) => ({ [`tally.voucher.${key}`]: { $regex: words, $options: "i" } })) }) };
  const [rows, total] = await Promise.all([TallyRow.find(match).sort({ "tally.voucher.date": -1, _id: -1 }).limit(200).lean(), TallyRow.countDocuments(match)]);
  return { rows: asSent(rows as never), total };
}

