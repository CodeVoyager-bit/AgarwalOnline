import { newId } from "../new-id";
import { formatPrice } from "../display";
import type { Item } from "./items";
import type { ShopRow } from "./shops";
import { rateFor, staffFloor } from "./rates";
import { billSum, limitProblem, paidSum, type Paid } from "./totals";
import { NAMED_BUYER_PAISE, PAY_WAY_VALUES, type PayWay, type Unit } from "./words";

/*
 * The New bill page, without its boxes: what it is given, the bill as it is being typed, and how that becomes what
 * is saved. Plain functions, so the page and its test share them. The server works everything out again.
 */
export type CounterShop = Pick<ShopRow, "id" | "name" | "town" | "phones" | "gstin" | "address" | "status" | "creditLimitPaise" | "creditDays" | "allowNext" | "discountPercent">;
export const toCounterShop = ({ id, name, town, phones, gstin, address, status, creditLimitPaise, creditDays, allowNext, discountPercent }: CounterShop): CounterShop => ({
  id, name, town, phones, gstin, address, status, creditLimitPaise, creditDays, allowNext, discountPercent,
});
/** Read fresh when a shop is picked, with the shop as it is now: an owner may just have changed its limit. */
export type CounterTerms = {
  shop: CounterShop;
  rates: Record<string, number>;
  last: Record<string, { ratePaise: number; at: string }>;
  owedPaise: number;
  latePaise: number;
};
export type CounterData = { items: Item[]; shops: CounterShop[]; limitPercent: number; owner: boolean; manager: boolean; test: boolean };

/** What the page hears back once a bill is saved. */
export type SavedBill = { id: string; number: string; totalPaise: number; udhaarPaise: number; name?: string; phone?: string; test: boolean; /** The WhatsApp message with the bill's link. */ text: string };

export type CounterLine = {
  key: string;
  /** None for an item typed in by hand. */
  itemId?: string;
  name: string;
  unit: Unit;
  quantity: string;
  /** Null follows the shop's rate for that quantity; otherwise what staff typed. */
  rate: string | null;
  /** Only when the item has no GST rate of its own. */
  gst: string;
  keep: boolean;
};
export const PAY_CHOICES = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank or cheque" },
  { value: "udhaar", label: "Udhaar" },
  { value: "split", label: "In parts" },
] as const;
export type PayChoice = (typeof PAY_CHOICES)[number]["value"];
export type CounterDraft = {
  requestId: string;
  /** Where it was started from: an order, a wrong bill, or nothing. */
  source: string;
  shopId: string | null;
  buyer: { name: string; phone: string; address: string; gstin: string };
  lines: CounterLine[];
  less: string;
  pay: PayChoice;
  parts: Record<PayWay, string>;
  sent: boolean;
  note: string;
  orderId?: string;
  /** Saved but not answered yet: exactly this is sent again until the server answers. */
  waiting?: { input: Record<string, unknown>; tries: number };
};
export const newDraft = (more: Partial<CounterDraft> = {}): CounterDraft => ({
  requestId: newId(),
  source: "",
  shopId: null,
  buyer: { name: "", phone: "", address: "", gstin: "" },
  lines: [],
  less: "",
  pay: "cash",
  parts: { cash: "", upi: "", bank: "" },
  sent: false,
  note: "",
  ...more,
});

/** Rupees as typed, in paise: 0 for an empty box, null when it isn't an amount. */
export function paiseOf(text: string) {
  const value = text.replaceAll(",", "").trim();
  if (!value) return 0;
  return /^\d{1,9}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : null;
}

/** Items for what was typed: a code or a barcode first, then names that begin with it, then any that hold every word. */
export function findIn<T>(rows: T[], query: string, texts: (row: T) => (string | undefined)[], codes: (row: T) => (string | undefined)[], limit = 8) {
  const whole = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!whole) return [];
  const words = whole.split(" ");
  const found: { row: T; rank: number }[] = [];
  for (const row of rows) {
    if (codes(row).some((code) => code?.toLowerCase() === whole)) {
      found.push({ row, rank: 0 });
      continue;
    }
    const all = [...texts(row), ...codes(row)].filter(Boolean).join(" ").toLowerCase();
    if (words.every((word) => all.includes(word))) found.push({ row, rank: all.startsWith(whole) ? 1 : ` ${all}`.includes(` ${words[0]}`) ? 2 : 3 });
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ row }) => row);
}

/** One line as it stands: its rate, where that came from, and what is wrong with it. */
export function readLine(line: CounterLine, item: Item | undefined, shop: CounterShop | null, terms: CounterTerms | null, data: Pick<CounterData, "limitPercent" | "owner">) {
  const quantity = /^\d{1,5}$/.test(line.quantity.trim()) ? Number(line.quantity) : 0;
  const usual = item ? rateFor(item, quantity || item.slabs[0]?.minQuantity || 1, { ownPaise: line.itemId ? terms?.rates[line.itemId] : null, discountPercent: shop?.discountPercent }) : null;
  const typed = line.rate != null && line.rate.trim() !== "";
  const ratePaise = typed ? paiseOf(line.rate!) : (usual?.ratePaise ?? 0);
  const floorPaise = usual && item && !data.owner ? staffFloor(usual, data.limitPercent, item.lowestPaise) : null;
  const gst = item?.gstRatePercent ?? (line.gst === "" ? undefined : Number(line.gst));
  const problem = !quantity
    ? "Enter how many."
    : ratePaise == null || ratePaise <= 0
      ? "Enter the rate."
      : item?.mrpPaise && ratePaise > item.mrpPaise
        ? `Above the MRP ${formatPrice(item.mrpPaise)}.`
        : floorPaise != null && ratePaise < floorPaise
          ? `The lowest you can give is ${formatPrice(floorPaise)}.`
          : gst == null
            ? "Choose its GST rate."
            : null;
  return { quantity, ratePaise: ratePaise ?? 0, usual, typed, floorPaise, gst, problem };
}

/** The whole bill as it stands: the sums on the screen, what stops it being saved, and what is sent. */
export function readDraft(draft: CounterDraft, data: CounterData, terms: CounterTerms | null) {
  const items = new Map(data.items.map((item) => [item.id, item]));
  const shop = draft.shopId ? (terms?.shop ?? data.shops.find((row) => row.id === draft.shopId) ?? null) : null;
  const lines = draft.lines.map((line) => {
    const item = line.itemId ? items.get(line.itemId) : undefined;
    return { line, item, ...readLine(line, item, shop, terms, data) };
  });
  const less = paiseOf(draft.less);
  const sums = billSum(lines, less ?? 0);
  const parts = PAY_WAY_VALUES.map((method) => ({ method, amountPaise: paiseOf(draft.parts[method]) }));
  const paid: Paid[] =
    draft.pay === "udhaar" ? [] : draft.pay === "split" ? parts.map(({ method, amountPaise }) => ({ method, amountPaise: amountPaise ?? 0 })).filter((part) => part.amountPaise) : [{ method: draft.pay, amountPaise: sums.totalPaise }];
  const udhaarPaise = sums.totalPaise - paidSum(paid);
  const gstin = shop ? shop.gstin : draft.buyer.gstin.trim();
  const named = shop ? Boolean(shop.address) : Boolean(draft.buyer.name.trim() && draft.buyer.address.trim());
  const needsName = sums.totalPaise >= NAMED_BUYER_PAISE && !gstin && !named;
  const over = data.owner ? null : limitProblem(
    lines.map(({ line, quantity, ratePaise, floorPaise }) => ({ name: line.name, quantity, ratePaise, floorPaise })),
    less ?? 0,
  );
  const bad = lines.find((line) => line.problem);
  const problem = !lines.length
    ? "Add at least one item."
    : bad
      ? `${bad.line.name}: ${bad.problem}`
      : less == null
        ? "Less: enter an amount in rupees."
        : less > sums.subtotalPaise
          ? "More is taken off than the bill comes to."
          : over
            ? over
            : needsName
              ? shop
                ? `A bill of ₹50,000 or more needs ${shop.name}’s address. Add it on the shop’s page.`
                : "A bill of ₹50,000 or more needs the buyer’s name and address."
              : draft.pay === "split" && parts.some((part) => part.amountPaise == null)
                ? "How it is paid: enter amounts in rupees."
                : udhaarPaise < 0
                  ? "More is paid than the bill comes to."
                  : udhaarPaise > 0 && !shop
                    ? "Someone who isn’t in the shop list pays in full."
                    : null;
  const input = {
    requestId: draft.requestId,
    shopId: draft.shopId ?? undefined,
    buyer: draft.shopId ? {} : draft.buyer,
    lines: lines.map(({ line, item, quantity, ratePaise, gst, usual }) => ({
      itemId: line.itemId,
      name: line.name,
      unit: item?.unit ?? line.unit,
      quantity,
      ratePaise,
      gstRatePercent: gst,
      keep: Boolean(line.keep && shop && line.itemId && ratePaise !== usual?.ratePaise) || undefined,
    })),
    lessPaise: less ?? 0,
    paid,
    sent: draft.sent,
    note: draft.note,
    orderId: draft.orderId,
    totalPaise: sums.totalPaise,
  };
  return { shop, lines, sums, paid, udhaarPaise, needsName, problem, input };
}
