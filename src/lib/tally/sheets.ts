import { z } from "zod";
import { GST_RATES, isGstRate, type GstRate } from "../tax/gst";

/*
 * The portal's own sheets: each is a kind of work done in Tally (a bank statement, supplier bills, the
 * counter's daily total), laid out as rows to type or paste. Plain functions and no database, so the grid in
 * the browser and the server read a row the same way: checkEntry() turns rows into one Tally voucher, or says
 * what is still missing. Cells are kept as the words typed, so an unfinished row can be saved and finished later.
 */

export type Row = Record<string, string>;
export type SheetColumn = {
  key: string;
  label: string;
  kind: "date" | "text" | "ledger" | "item" | "money" | "number" | "gst" | "place";
  /** May be left out of the sheet in its setup. */
  optional?: true;
  /** Header words other programs use for it, for matching an Excel file's columns. */
  also?: string[];
};

const ledger = z.string().trim().max(100, "A ledger name can be at most 100 characters.").default("");
const voucherType = z.string().trim().min(1, "Type the voucher type’s name as it is in Tally.").max(60);
const common = {
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.string().trim().min(1, "Give the sheet a name.").max(40, "A sheet’s name can be at most 40 characters."),
  /** Optional columns turned off. */
  hidden: z.array(z.string().max(20)).max(20).default([]),
  /** The narration when a row has none of its own. */
  note: z.string().trim().max(200).default(""),
  /** The heading each column had in the last file added, so the next one from the same place matches by itself. */
  heads: z.record(z.string().max(20), z.string().max(200)).default({}),
};
const rateLedgers = z.object({ goods: ledger, cgst: ledger, sgst: ledger, igst: ledger });
export type RateLedgers = z.infer<typeof rateLedgers>;
const noLedgers: RateLedgers = { goods: "", cgst: "", sgst: "", igst: "" };

/** Money in and out of one ledger, a bank or the cash box: each row is a payment, a receipt or a contra. */
const bankSheet = z.object({
  layout: z.literal("bank"),
  ...common,
  ledger,
  paid: voucherType.default("Payment"),
  received: voucherType.default("Receipt"),
  moved: voucherType.default("Contra"),
  /** Words in a line's details that always mean a ledger. */
  rules: z
    .array(z.object({ words: z.string().trim().min(1, "Type the words to look for.").max(80), ledger: z.string().trim().min(1, "Choose the rule’s ledger.").max(100) }))
    .max(300)
    .default([]),
});
/** Bills with GST added on top, one row an item (or a GST rate). Rows with the same bill are one voucher. */
const billSheet = z.object({
  layout: z.literal("bill"),
  ...common,
  voucherType,
  direction: z.enum(["purchase", "sales", "sales-return", "purchase-return"]),
  /** Whether each row names a stock item, so Tally's stock moves too. */
  stock: z.boolean().default(true),
  rates: z.object(Object.fromEntries(GST_RATES.map((rate) => [String(rate), rateLedgers.default(noLedgers)])) as Record<`${GstRate}`, z.ZodDefault<typeof rateLedgers>>),
  roundOff: ledger,
});
const simpleLine = z.object({
  key: z.string().regex(/^[a-z0-9]{1,10}$/),
  side: z.enum(["dr", "cr"]),
  /** Always this ledger; blank asks for one in every row. */
  ledger,
  label: z.string().trim().max(40).default(""),
  /** Typed in each row, worked out as GST inside what was typed, or whatever is left over. */
  amount: z.enum(["typed", "balance", "gst"]),
  rate: z.number().refine(isGstRate).default(18),
});
export type SimpleLine = z.infer<typeof simpleLine>;
/** One row, one voucher, with the ledgers and columns its owner chose. */
const simpleSheet = z.object({
  layout: z.literal("simple"),
  ...common,
  voucherType,
  lines: z
    .array(simpleLine)
    .min(2, "An entry needs at least two lines: a debit and a credit.")
    .max(12)
    .refine((lines) => new Set(lines.map((line) => line.side)).size === 2, "An entry needs both a debit and a credit line.")
    .refine((lines) => lines.some((line) => line.amount === "typed"), "At least one line’s amount has to be typed.")
    .refine((lines) => lines.filter((line) => line.amount === "balance").length <= 1, "Only one line can take the balance."),
});
/** Any entry at all: each row is a debit or a credit, and an entry runs until the next date. */
const journalSheet = z.object({ layout: z.literal("journal"), ...common, voucherType });

export const sheetSchema = z.discriminatedUnion("layout", [bankSheet, billSheet, simpleSheet, journalSheet]);
export type TallySheet = z.infer<typeof sheetSchema>;
export type BillDirection = z.infer<typeof billSheet>["direction"];

const isPurchase = (direction: BillDirection) => direction === "purchase" || direction === "purchase-return";

/** A sheet's columns, in order. */
export function allColumns(sheet: TallySheet): SheetColumn[] {
  const date: SheetColumn = { key: "date", label: "Date", kind: "date", also: ["txndate", "transactiondate", "trandate", "billdate", "invoicedate", "voucherdate", "postdate"] };
  const note: SheetColumn = { key: "note", label: "Note", kind: "text", optional: true, also: ["remark", "comment"] };
  if (sheet.layout === "bank")
    return [
      date,
      { key: "details", label: "Details", kind: "text", also: ["narration", "description", "particulars", "transactiondetails", "transactionremarks", "remarks"] },
      { key: "ref", label: "Ref no.", kind: "text", optional: true, also: ["chq", "cheque", "ref", "utr", "instrument"] },
      { key: "out", label: "Paid out", kind: "money", also: ["withdrawal", "debit", "dramount", "dr"] },
      { key: "in", label: "Paid in", kind: "money", also: ["deposit", "credit", "cramount", "cr"] },
      { key: "ledger", label: "Ledger in Tally", kind: "ledger", also: ["ledger", "account", "head"] },
      note,
    ];
  if (sheet.layout === "bill")
    return [
      date,
      isPurchase(sheet.direction)
        ? { key: "party", label: "Supplier", kind: "ledger", also: ["party", "vendor", "seller", "name"] }
        : { key: "party", label: "Customer", kind: "ledger", also: ["party", "buyer", "name"] },
      { key: "number", label: "Bill no.", kind: "text", also: ["invoiceno", "invoicenumber", "billno", "billnumber", "voucherno", "invno"] },
      ...(sheet.stock
        ? ([
            { key: "item", label: "Item", kind: "item", also: ["product", "description", "particulars", "goods", "stockitem"] },
            { key: "qty", label: "Qty", kind: "number", also: ["quantity", "pcs", "nos"] },
            { key: "price", label: "Price", kind: "money", optional: true, also: ["rate", "unitprice"] },
            { key: "disc", label: "Disc. %", kind: "number", optional: true, also: ["discount", "disc"] },
          ] satisfies SheetColumn[])
        : []),
      { key: "gst", label: "GST %", kind: "gst", also: ["gst", "taxrate", "gstrate", "tax"] },
      { key: "amount", label: "Before GST", kind: "money", also: ["taxable", "taxablevalue", "amount", "value"] },
      { key: "place", label: "State", kind: "place", optional: true, also: ["place"] },
      { key: "total", label: "Bill total", kind: "money", optional: true, also: ["total", "totalamount", "invoicetotal", "grandtotal", "netamount", "invoicevalue"] },
      note,
    ];
  const number: SheetColumn = { key: "number", label: "Number", kind: "text", optional: true, also: ["voucherno", "no", "billno"] };
  if (sheet.layout === "journal")
    return [
      date,
      number,
      { key: "ledger", label: "Ledger", kind: "ledger", also: ["particulars", "account", "head"] },
      { key: "dr", label: "Debit", kind: "money", also: ["dr"] },
      { key: "cr", label: "Credit", kind: "money", also: ["cr"] },
      note,
    ];
  return [
    date,
    number,
    ...sheet.lines.flatMap((line): SheetColumn[] => {
      const label = line.label || line.ledger || (line.side === "dr" ? "Debit" : "Credit");
      return [
        ...(line.ledger ? [] : [{ key: `l${line.key}`, label: line.amount === "typed" ? `${label}: ledger` : label, kind: "ledger" } as const]),
        ...(line.amount === "typed" ? [{ key: `a${line.key}`, label: line.ledger ? label : `${label}: amount`, kind: "money" } as const] : []),
      ];
    }),
    note,
  ];
}
export const columnsOf = (sheet: TallySheet) => allColumns(sheet).filter((column) => !(column.optional && sheet.hidden.includes(column.key)));

// ---------- reading what was typed ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
function day(year: number, month: number, date: number) {
  const full = year < 100 ? 2000 + year : year;
  const at = new Date(Date.UTC(full, month - 1, date));
  if (full < 2000 || full > 2099 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== date) return null;
  return `${full}-${pad(month)}-${pad(date)}`;
}
/**
 * A day as people and banks write it (5/12/2026, 05-Dec-26, 2026-12-05, or Excel's own day number), as
 * "2026-12-05"; the day always comes before the month. With `near`, short forms work as they do in Tally:
 * "5" is the 5th of that month, "5/12" the 5th of December closest to it.
 */
export function parseDay(typed: string, near?: string): string | null {
  const text = typed.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, "");
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (match) return day(+match[1], +match[2], +match[3]);
  match = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(text);
  if (match) return day(+match[3], +match[2], +match[1]);
  match = /^(\d{1,2})[-/. ]?([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})?$/i.exec(text);
  if (match) {
    const month = MONTHS.indexOf(match[2].toLowerCase()) + 1;
    if (!month) return null;
    if (match[3]) return day(+match[3], month, +match[1]);
    return near ? closest(near, month, +match[1]) : null;
  }
  // Excel counts days from 30 December 1899
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+text) * 86_400_000).toISOString().slice(0, 10);
  if (!near) return null;
  match = /^(\d{1,2})[-/. ](\d{1,2})$/.exec(text);
  if (match) return closest(near, +match[2], +match[1]);
  if (/^\d{1,2}$/.test(text)) return day(+near.slice(0, 4), +near.slice(5, 7), +text);
  return null;
}
function closest(near: string, month: number, date: number) {
  const year = +near.slice(0, 4);
  const from = Date.parse(near);
  return (
    [year - 1, year, year + 1]
      .flatMap((each) => day(each, month, date) ?? [])
      .sort((a, b) => Math.abs(Date.parse(a) - from) - Math.abs(Date.parse(b) - from))[0] ?? null
  );
}
/** "2026-12-05" as the sheets show it, "05-12-2026". */
export const showDay = (iso: string) => iso.split("-").reverse().join("-");

/** Rupees as typed or pasted ("₹1,200.50", "500.00 Cr") in paise; null when blank, NaN when it isn't an amount. */
export function parsePaise(typed = ""): number | null {
  const text = typed.replace(/₹|\bRs\.?|\bINR\b|,|\s/gi, "").replace(/(cr|dr)\.?$/i, "");
  if (!text || text === "-") return null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Math.round(Number(text) * 100) : NaN;
}
const parseNumber = (typed = "") => {
  const text = typed.replace(/[,%\s]/g, "");
  return !text ? null : /^(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
};
/** A cell as it is kept once someone leaves it: dates in one form, amounts without signs or commas. */
export function tidy(kind: SheetColumn["kind"], typed: string, near?: string) {
  const text = typed.replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (kind === "date") {
    const iso = parseDay(text, near);
    return iso ? showDay(iso) : text;
  }
  if (kind === "money") {
    const paise = parsePaise(text);
    if (paise === null) return "";
    return Number.isNaN(paise) ? text : (paise / 100).toFixed(2).replace(/\.00$/, "");
  }
  if (kind === "gst") {
    const rate = parseNumber(text);
    // Excel keeps 18% as 0.18
    return rate !== null && rate > 0 && rate < 1 ? String(Math.round(rate * 100)) : rate === null || Number.isNaN(rate) ? text : String(rate);
  }
  if (kind === "place") return isElsewhere(text) ? "Other state" : "";
  return text;
}
const isElsewhere = (text = "") => {
  const place = text.trim().toLowerCase();
  return Boolean(place) && !["maharashtra", "mh", "27", "27-maharashtra", "local", "same state", "no"].includes(place);
};

// ---------- rows into vouchers ----------

/** The cells that say which entry a row belongs to; null when every row is an entry of its own. */
const headOf = (sheet: TallySheet) => (sheet.layout === "bill" ? ["date", "party", "number"] : sheet.layout === "journal" ? ["date", "number"] : null);
export const isBlank = (row: Row) => !Object.entries(row).some(([key, value]) => key !== "guess" && value?.trim());

/**
 * Which rows make one entry. On a bill or a journal, a row that leaves the date, name and number blank, or
 * repeats all of them, carries on with the entry above. Rows with nothing in them belong to none.
 */
export function groupRows(sheet: TallySheet, rows: Row[]): number[][] {
  const head = headOf(sheet);
  const groups: number[][] = [];
  rows.forEach((row, index) => {
    if (isBlank(row)) return;
    const above = groups.at(-1);
    if (head && above) {
      const first = rows[above[0]];
      const same = head.every((key) => (row[key] ?? "").trim().toLowerCase() === (first[key] ?? "").trim().toLowerCase());
      if (head.every((key) => !row[key]?.trim()) || (row.number?.trim() && same)) return void above.push(index);
    }
    groups.push([index]);
  });
  return groups;
}

export type EntryVoucher = {
  type: string;
  /** "2026-12-05" */
  date: string;
  number?: string;
  /** The supplier's own bill number. */
  reference?: string;
  party: string;
  narration: string;
  /** Debits are positive, credits negative; with the items, they add up to nothing. */
  postings: { ledger: string; paise: number }[];
  items: { name: string; quantity: number; paise: number; ledger: string }[];
  totalPaise: number;
};
/** `row` counts from the entry's first row. A problem with no cell is about the sheet's setup. */
export type Problem = { row: number; key?: string; text: string };
export type Checked = { voucher: EntryVoucher | null; problems: Problem[]; date: string | null; totalPaise: number };

/** What a bill's line comes to before GST, from its price, quantity and discount; null until they are there. */
export function lineAmount(row: Row): number | null {
  const [price, quantity, off] = [parsePaise(row.price), parseNumber(row.qty), parseNumber(row.disc) ?? 0];
  return price && price > 0 && quantity && quantity > 0 && off >= 0 && off <= 100 ? Math.round((price * quantity * (100 - off)) / 100) : null;
}

/** Works out one entry. `cash` holds the ledgers (in small letters) that are banks or cash: money between two is a contra. */
export function checkEntry(sheet: TallySheet, rows: Row[], cash: ReadonlySet<string> = new Set()): Checked {
  const problems: Problem[] = [];
  const problem = (row: number, key: string | undefined, text: string) => void problems.push({ row, key, text });
  const cell = (row: number, key: string) => rows[row][key]?.trim() ?? "";
  const money = (row: number, key: string) => {
    const paise = parsePaise(rows[row][key]);
    if (paise !== null && !(paise >= 0)) {
      problem(row, key, "Type an amount in rupees, like 1250.50");
      return null;
    }
    return paise || null;
  };
  const need = (row: number, key: string, text: string) => cell(row, key) || (problem(row, key, text), "");
  const setUp = (name: string, what: string) => name || (problem(0, undefined, `Setup has no ledger for ${what}`), "");

  const date = parseDay(cell(0, "date"));
  if (!date) problem(0, "date", cell(0, "date") ? "Type the date like 05-12-2026" : "Type the date");
  const note = cell(0, "note") || sheet.note;
  const postings: EntryVoucher["postings"] = [];
  const items: EntryVoucher["items"] = [];
  const post = (name: string, paise: number) => {
    const same = postings.find((posting) => posting.ledger.toLowerCase() === name.toLowerCase() && Math.sign(posting.paise) === Math.sign(paise));
    if (same) same.paise += paise;
    else if (paise) postings.push({ ledger: name, paise });
  };
  let [type, party, narration, totalPaise] = ["", "", note, 0];
  let number: string | undefined;
  let reference: string | undefined;

  if (sheet.layout === "bank") {
    const [out, into] = [money(0, "out"), money(0, "in")];
    if (out && into) problem(0, "in", "A row is money out or money in, not both");
    else if (!out && !into) problem(0, "out", "Type the amount paid out or in");
    const own = setUp(sheet.ledger, "this bank or cash box");
    party = need(0, "ledger", "Choose the ledger");
    if (party && cell(0, "guess")) problem(0, "ledger", "Suggested from last time: accept it or change it");
    totalPaise = out ?? into ?? 0;
    post(party, out ? totalPaise : -totalPaise);
    post(own, out ? -totalPaise : totalPaise);
    type = cash.has(party.toLowerCase()) ? sheet.moved : out ? sheet.paid : sheet.received;
    narration = [note, cell(0, "details"), cell(0, "ref") && `Ref ${cell(0, "ref")}`].filter(Boolean).join(" - ");
  } else if (sheet.layout === "simple") {
    type = sheet.voucherType;
    const typed = new Map(sheet.lines.filter((line) => line.amount === "typed").map((line) => [line.key, money(0, `a${line.key}`)]));
    const base = [...typed.values()].reduce<number>((sum, paise) => sum + (paise ?? 0), 0);
    if (!base && !problems.some((each) => each.key?.startsWith("a"))) problem(0, `a${[...typed.keys()][0]}`, "Type the amount");
    let left = 0;
    const lines = sheet.lines.map((line) => {
      const paise = line.amount === "typed" ? (typed.get(line.key) ?? 0) : line.amount === "gst" ? Math.round((base * line.rate) / (100 + line.rate) / 2) : 0;
      left += line.side === "dr" ? paise : -paise;
      return { line, paise };
    });
    for (const { line, paise } of lines) {
      // the balance goes on its own side; if the rest is already heavier there, the row doesn't work out
      const amount = line.amount === "balance" ? (line.side === "dr" ? -left : left) : paise;
      if (line.amount === "balance" && amount < 0) problem(0, undefined, "The debit and credit sides don’t work out: check this sheet’s setup");
      if (!amount) continue;
      const name = line.ledger || need(0, `l${line.key}`, "Choose the ledger");
      post(name, line.side === "dr" ? amount : -amount);
      party ||= line.ledger ? "" : name;
    }
    if (left && !sheet.lines.some((line) => line.amount === "balance")) problem(0, undefined, `Debit and credit differ by ${rupees(Math.abs(left))}`);
    party ||= postings[0]?.ledger ?? "";
    totalPaise = postings.reduce((sum, { paise }) => sum + Math.max(paise, 0), 0);
    number = cell(0, "number") || undefined;
  } else if (sheet.layout === "journal") {
    type = sheet.voucherType;
    rows.forEach((_, row) => {
      const [dr, cr] = [money(row, "dr"), money(row, "cr")];
      const name = need(row, "ledger", "Choose the ledger");
      if (dr && cr) problem(row, "cr", "A row is a debit or a credit, not both");
      else if (!dr && !cr) problem(row, "dr", "Type the debit or the credit");
      post(name, (dr ?? 0) - (cr ?? 0));
      party ||= name;
    });
    const gap = postings.reduce((sum, { paise }) => sum + paise, 0);
    totalPaise = postings.reduce((sum, { paise }) => sum + Math.max(paise, 0), 0);
    if (gap && !problems.length) problem(rows.length - 1, gap > 0 ? "cr" : "dr", `Debit and credit differ by ${rupees(Math.abs(gap))}`);
    number = cell(0, "number") || undefined;
  } else {
    type = sheet.voucherType;
    party = need(0, "party", isPurchase(sheet.direction) ? "Choose the supplier" : "Choose the customer");
    // goods that come in are a debit, and so is the GST on them; the other side is the party
    const goods = sheet.direction === "purchase" || sheet.direction === "sales-return" ? 1 : -1;
    const kind = isPurchase(sheet.direction) ? "purchases" : "sales";
    const away = rows.some((row) => isElsewhere(row.place));
    const byRate = new Map<GstRate, number>();
    rows.forEach((_, row) => {
      const rate = parseNumber(cell(row, "gst"));
      if (rate === null || !isGstRate(rate)) problem(row, "gst", `GST is ${GST_RATES.join(", ")}%`);
      const item = sheet.stock ? need(row, "item", "Choose the item") : "";
      const quantity = sheet.stock ? parseNumber(cell(row, "qty")) : null;
      if (sheet.stock && !(quantity! > 0)) problem(row, "qty", "Type the quantity");
      const off = parseNumber(cell(row, "disc")) ?? 0;
      if (!(off >= 0 && off <= 100)) problem(row, "disc", "A discount is 0 to 100%");
      money(row, "price");
      const paise = money(row, "amount") ?? lineAmount(rows[row]);
      if (!paise && !problems.some((each) => each.row === row && ["amount", "price", "qty"].includes(each.key ?? "")))
        problem(row, "amount", sheet.stock ? "Type the price, or the amount before GST" : "Type the amount before GST");
      if (!paise || rate === null || !isGstRate(rate)) return;
      byRate.set(rate, (byRate.get(rate) ?? 0) + paise);
      const goodsLedger = sheet.rates[`${rate}`].goods || (byRate.get(rate) === paise ? setUp("", `${kind} at ${rate}%`) : "");
      if (item && quantity) items.push({ name: item, quantity, paise: goods * paise, ledger: goodsLedger });
      else post(goodsLedger, goods * paise);
    });
    let sum = 0;
    for (const [rate, taxable] of byRate) {
      const ledgers = sheet.rates[`${rate}`];
      sum += taxable;
      if (!rate) continue;
      if (away) {
        const tax = Math.round((taxable * rate) / 100);
        post(setUp(ledgers.igst, `IGST at ${rate}%`), goods * tax);
        sum += tax;
      } else {
        const half = Math.round((taxable * rate) / 200);
        post(setUp(ledgers.cgst, `CGST at ${rate / 2}%`), goods * half);
        post(setUp(ledgers.sgst, `SGST at ${rate / 2}%`), goods * half);
        sum += 2 * half;
      }
    }
    const written = rows.map((_, row) => money(row, "total")).find((paise) => paise !== null) ?? null;
    totalPaise = written ?? sum;
    const off = totalPaise - sum;
    if (off && sum) {
      // suppliers round a bill to the rupee; more than that is a slip somewhere
      if (Math.abs(off) > 100) problem(0, "total", `The items and GST come to ${rupees(sum)}, not ${rupees(totalPaise)}`);
      else post(setUp(sheet.roundOff, "round off"), goods * off);
    }
    postings.unshift({ ledger: party, paise: -goods * totalPaise });
    if (sheet.direction === "purchase") reference = need(0, "number", "Type the supplier’s bill number");
    else number = cell(0, "number") || undefined;
  }

  // the last word: Tally refuses an entry whose two sides differ
  const gap = [...postings, ...items].reduce((sum, { paise }) => sum + paise, 0);
  if (!problems.length && gap) problem(0, undefined, `Debit and credit differ by ${rupees(Math.abs(gap))}`);
  return {
    voucher: problems.length || !date ? null : { type, date, number, reference, party, narration: narration.slice(0, 500), postings, items, totalPaise },
    problems,
    date,
    totalPaise,
  };
}
/** The supplier's bill number and name, within the tax year it belongs to: the same one twice is a slip. */
export function billKey(party: string, number: string, date: string) {
  const year = +date.slice(0, 4) - (+date.slice(5, 7) < 4 ? 1 : 0);
  return [party, number, year].join("|").toLowerCase();
}
export type Entry = Checked & { /** Places in the sheet's rows. */ rows: number[] };
/** Every entry in a sheet's rows. `given` holds the supplier bills (billKey) already in a file. */
export function checkSheet(sheet: TallySheet, rows: Row[], cash: ReadonlySet<string>, given: ReadonlySet<string> = new Set()): Entry[] {
  const seen = new Set<string>();
  return groupRows(sheet, rows).map((places) => {
    const entry = { ...checkEntry(sheet, places.map((place) => rows[place]), cash), rows: places };
    const { voucher } = entry;
    if (!voucher?.reference) return entry;
    const key = billKey(voucher.party, voucher.reference, voucher.date);
    const text = given.has(key) ? "This supplier’s bill is already in a file" : seen.has(key) ? "This supplier’s bill is already in this sheet" : "";
    seen.add(key);
    return text ? { ...entry, voucher: null, problems: [{ row: 0, key: "number", text }] } : entry;
  });
}
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// ---------- suggesting a ledger ----------

const NOISE = new Set(["upi", "neft", "imps", "rtgs", "ach", "nach", "dr", "cr", "to", "by", "from", "for", "ref", "no", "txn", "transfer", "trf", "tpt", "payment", "pay", "paid", "via", "the", "p2a", "p2m", "p2v"]);
/** What stays the same each time the same person is paid: the names and UPI IDs, without numbers and bank words. */
export const detailsKey = (details = "") =>
  details
    .toLowerCase()
    .split(/[\s/\-_:,;|*()]+/)
    .filter((word) => word.length > 1 && !NOISE.has(word) && (word.includes("@") || !/\d/.test(word)))
    .join(" ");
/** The ledger for a bank line: the owner's own rule, or (as a guess to be accepted) what the same details had before. */
export function suggestLedger(details: string, rules: { words: string; ledger: string }[], before: ReadonlyMap<string, string>): { ledger: string; guess: boolean } | null {
  const text = details.toLowerCase();
  const rule = rules.find(({ words }) => text.includes(words.toLowerCase()));
  if (rule) return { ledger: rule.ledger, guess: false };
  const key = detailsKey(details);
  const ledger = key && before.get(key);
  return ledger ? { ledger, guess: true } : null;
}

// ---------- ready-made sheets ----------

export type LedgerDefaults = { cash?: string; bank?: string } & { [key in `${"sales" | "cgst" | "sgst"}${GstRate}`]?: string };
type Template = { title: string; about: string; make: (known: LedgerDefaults) => object };
const salesLedgers = (known: LedgerDefaults) =>
  Object.fromEntries(GST_RATES.map((rate) => [rate, { goods: known[`sales${rate}`] ?? "", cgst: known[`cgst${rate}`] ?? "", sgst: known[`sgst${rate}`] ?? "", igst: "" }]));
const noRates = Object.fromEntries(GST_RATES.map((rate) => [rate, noLedgers]));
/** Bill columns most bills don't need, off until someone wants them: with these on, the grid is wider than a laptop. */
const RARE = ["disc", "place", "note"];
/** What a new sheet can start from. The first five are there from the start. */
export const TEMPLATES = {
  bank: {
    title: "Bank statement",
    about: "Upload the statement; each line becomes a payment, receipt or contra, with its ledger suggested.",
    make: (known) => ({ layout: "bank", ledger: known.bank ?? "", hidden: ["note"] }),
  },
  purchases: {
    title: "Purchase bills",
    about: "Suppliers’ bills, item by item. GST and round off are worked out.",
    make: () => ({ layout: "bill", voucherType: "Purchase", direction: "purchase", rates: noRates, hidden: RARE }),
  },
  counter: {
    title: "Counter sales",
    about: "One row a day: what came in as cash and what came by UPI.",
    make: (known) => ({
      layout: "simple",
      voucherType: "Sales",
      note: "Counter sales",
      hidden: ["number"],
      lines: [
        { key: "cash", side: "dr", ledger: known.cash ?? "Cash", label: "Cash", amount: "typed" },
        { key: "upi", side: "dr", ledger: known.bank ?? "Bank", label: "UPI", amount: "typed" },
        { key: "sales", side: "cr", ledger: "Counter Sales", label: "Counter sales", amount: "balance" },
      ],
    }),
  },
  "sales-returns": {
    title: "Sales returns",
    about: "Goods customers sent back, as credit notes.",
    make: (known) => ({ layout: "bill", voucherType: "Credit Note", direction: "sales-return", rates: salesLedgers(known), hidden: RARE }),
  },
  "purchase-returns": {
    title: "Purchase returns",
    about: "Goods sent back to suppliers, as debit notes.",
    make: () => ({ layout: "bill", voucherType: "Debit Note", direction: "purchase-return", rates: noRates, hidden: RARE }),
  },
  "cash-book": {
    title: "Cash book",
    about: "Cash paid out and cash received, day by day: tea, transport, small bills.",
    make: (known) => ({ layout: "bank", ledger: known.cash ?? "Cash", hidden: ["ref", "note"] }),
  },
  sales: {
    title: "Sales bills",
    about: "Bills you gave outside the website, with GST worked out.",
    make: (known) => ({ layout: "bill", voucherType: "Sales", direction: "sales", rates: salesLedgers(known), hidden: RARE }),
  },
  journal: {
    title: "Any entry",
    about: "Debits and credits typed freely, as many lines as you need: salaries, adjustments, journals.",
    make: () => ({ layout: "journal", voucherType: "Journal" }),
  },
  own: {
    title: "Your own columns",
    about: "Choose the ledgers that are always the same, and what you type in each row.",
    make: (known) => ({
      layout: "simple",
      voucherType: "Payment",
      lines: [
        { key: "to", side: "dr", ledger: "", label: "Paid to", amount: "balance" },
        { key: "from", side: "cr", ledger: known.cash ?? "Cash", label: "Amount", amount: "typed" },
      ],
    }),
  },
} satisfies Record<string, Template>;
export type TemplateKey = keyof typeof TEMPLATES;
export const fromTemplate = (key: TemplateKey, id: string, name: string, known: LedgerDefaults) => sheetSchema.parse({ ...TEMPLATES[key].make(known), id, name });
export const starterSheets = (known: LedgerDefaults) =>
  (["bank", "purchases", "counter", "sales-returns", "purchase-returns"] as const).map((key) => fromTemplate(key, key, TEMPLATES[key].title, known));
