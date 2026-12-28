/** The short lists wholesale picks from, with the words people see. Plain data: pages, forms and the browser share it. */

/** What one of an item is. `code` is the unit's code in GST returns. */
export const UNITS = [
  { value: "piece", one: "piece", many: "pieces", code: "PCS" },
  { value: "dozen", one: "dozen", many: "dozen", code: "DOZ" },
  { value: "box", one: "box", many: "boxes", code: "BOX" },
  { value: "packet", one: "packet", many: "packets", code: "PAC" },
  { value: "set", one: "set", many: "sets", code: "SET" },
  { value: "ream", one: "ream", many: "reams", code: "PAC" },
  { value: "bundle", one: "bundle", many: "bundles", code: "BDL" },
  { value: "roll", one: "roll", many: "rolls", code: "ROL" },
  { value: "carton", one: "carton", many: "cartons", code: "CTN" },
  { value: "gross", one: "gross", many: "gross", code: "GRS" },
  { value: "pair", one: "pair", many: "pairs", code: "PRS" },
  { value: "bottle", one: "bottle", many: "bottles", code: "BTL" },
] as const;
export type Unit = (typeof UNITS)[number]["value"];
export const UNIT_VALUES = UNITS.map((unit) => unit.value) as [Unit, ...Unit[]];
const unitOf = (value: string) => UNITS.find((unit) => unit.value === value) ?? UNITS[0];
export const unitCode = (value: string) => unitOf(value).code;
/** "piece", "box of 10" */
/** "box of 10", however the note was typed: "10" or "of 10". */
export const unitWords = (unit: string, note?: string | null) => (note ? `${unitOf(unit).one} of ${note.replace(/^of\s+/i, "")}` : unitOf(unit).one);
/** "24 pieces", "1 box" */
export const countWords = (quantity: number, unit: string) => `${quantity} ${quantity === 1 ? unitOf(unit).one : unitOf(unit).many}`;

export const SHOP_KINDS = [
  { value: "stationery", label: "Stationery or books" },
  { value: "general", label: "General store" },
  { value: "kirana", label: "Kirana or grocery" },
  { value: "toys", label: "Toys and gifts" },
  { value: "school", label: "School or class" },
  { value: "other", label: "Something else" },
] as const;
export type ShopKind = (typeof SHOP_KINDS)[number]["value"];
export const shopKindLabel = (value?: string) => SHOP_KINDS.find((kind) => kind.value === value)?.label;

export const SHOP_STATES = ["pending", "approved", "declined", "paused"] as const;
export type ShopState = (typeof SHOP_STATES)[number];
export const SHOP_STATE_LABELS: Record<ShopState, string> = { pending: "To approve", approved: "Approved", declined: "Declined", paused: "Paused" };

export const PAY_WAYS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank or cheque" },
] as const;
export type PayWay = (typeof PAY_WAYS)[number]["value"];
export const PAY_WAY_VALUES = PAY_WAYS.map((way) => way.value) as [PayWay, ...PayWay[]];
export const payWayLabel = (value: string) => PAY_WAYS.find((way) => way.value === value)?.label ?? value;

export const MODES = [
  { value: "off", label: "Off" },
  { value: "testing", label: "Testing" },
  { value: "live", label: "In use" },
] as const;
export type Mode = (typeof MODES)[number]["value"];

export const ORDER_STATES = ["sent", "answered", "agreed", "billed", "cancelled"] as const;
export type OrderState = (typeof ORDER_STATES)[number];
/** The same five steps, said to staff and to the shop. */
export const ORDER_WORDS: Record<OrderState, { staff: string; shop: string }> = {
  sent: { staff: "To answer", shop: "Sent. We are checking what is available" },
  answered: { staff: "Waiting for the shop", shop: "Please check and say OK" },
  agreed: { staff: "To pack and bill", shop: "We are packing it" },
  billed: { staff: "Billed", shop: "Bill made" },
  cancelled: { staff: "Cancelled", shop: "Cancelled" },
};

/** The law doesn't let a business take this much or more in cash from one person in a day, or for one sale. */
export const CASH_CEILING_PAISE = 200_000_00;
/** From here a bill to a buyer without a GSTIN needs their name and address. */
export const NAMED_BUYER_PAISE = 50_000_00;
/** Goods worth more than this moved inside Maharashtra can need an e-way bill. */
export const EWAY_PAISE = 100_000_00;
