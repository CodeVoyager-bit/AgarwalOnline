import type { BillBar } from "../documents/bill-bar";
import { renderInvoice, type InvoiceLine, type LineFacts } from "../documents/invoice";
import { money } from "../documents/format";
import { formatIst, formatPrice } from "../display";
import { getEnv } from "../env";
import { shopSettings } from "../settings/shop";
import { GST_STATES } from "../tax/gst";
import type { Bill } from "./bills";
import { lineAmount, paidSum } from "./totals";
import { payWayLabel, unitCode } from "./words";

/** The papers a bill can be printed on, whatever Customize → Bills is set to. */
export const PAPERS = ["a4", "a5", "receipt"] as const;
export type Paper = (typeof PAPERS)[number];

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;
/** "Cash ₹500.00, udhaar ₹700.00" */
export function paymentWords(bill: Pick<Bill, "paid" | "udhaarPaise" | "kind">) {
  const parts = bill.paid.map((part) => `${payWayLabel(part.method)} ${money(part.amountPaise)}`);
  if (bill.udhaarPaise) parts.push(bill.kind === "bill" ? `Udhaar ${money(bill.udhaarPaise)}` : `Taken off the khata ${money(bill.udhaarPaise)}`);
  return parts.join(", ");
}
/** What the shop owed before, and owes now. */
export function balanceWords(bill: Pick<Bill, "beforePaise" | "totalPaise" | "paid" | "udhaarPaise" | "kind" | "dueAt" | "shopId">) {
  if (!bill.shopId || bill.beforePaise == null) return null;
  const now = bill.beforePaise + (bill.kind === "bill" ? bill.udhaarPaise : -bill.udhaarPaise);
  if (!bill.beforePaise && !bill.udhaarPaise) return null;
  const state = (paise: number) => (paise < 0 ? `${money(-paise)} in advance` : money(paise));
  const by = bill.kind === "bill" && bill.udhaarPaise && bill.dueAt ? ` Pay this bill by ${formatIst(bill.dueAt, DAY)}.` : "";
  return `Old balance ${state(bill.beforePaise)}. ${bill.kind === "bill" ? "This bill" : "This return"} ${money(bill.totalPaise)}${
    paidSum(bill.paid) ? `, ${bill.kind === "bill" ? "paid" : "given back"} ${money(paidSum(bill.paid))}` : ""
  }. Balance now ${state(now)}.${by}`;
}
export const paperFileName = (bill: Pick<Bill, "number" | "seller">) => `${bill.seller.legalName}-${bill.number}`.replace(/[^A-Za-z0-9]+/g, "-") + ".pdf";
export const paperText = (bill: Bill) =>
  `${bill.kind === "bill" ? "Bill" : "Return"} ${bill.number}, ${formatPrice(bill.totalPaise)}, from ${bill.seller.legalName}.${
    bill.kind === "bill" && bill.udhaarPaise && bill.dueAt ? ` ${formatPrice(bill.udhaarPaise)} to pay by ${formatIst(bill.dueAt, DAY)}.` : ""
  }`;

/** A wholesale bill or return as a page, in the bill style Agarwal Online uses. Everything on it was kept when it was made. */
export async function paperHtml(bill: Bill, { bar = null, paper }: { bar?: BillBar | null; paper?: Paper } = {}) {
  const [saved, pay] = await Promise.all([shopSettings("bill"), shopSettings("quotation")]);
  const look = { ...saved, ...(paper ? { paper } : {}), ...(bill.kind === "return" ? { thankYou: "" } : {}) };
  const facts = new Map<string, LineFacts>(bill.lines.map((line) => [line.id, { mrpPaise: line.mrpPaise, hsnCode: line.hsnCode, gstRatePercent: line.gstRatePercent, nameMr: line.nameMr }]));
  const items: InvoiceLine[] = bill.lines.map((line) => ({
    variantId: line.id,
    name: line.name,
    label: line.unitNote ?? "",
    quantity: line.quantity,
    pricePaise: line.ratePaise,
    linePaise: lineAmount(line),
  }));
  const state = GST_STATES.find((entry) => entry.code === bill.seller.stateCode);
  // the receipt roll has no room for a rate column, so the rate goes with the quantity
  const quantities = bill.lines.map((line) => `${line.quantity} ${unitCode(line.unit)}${look.paper === "receipt" ? ` × ${line.ratePaise / 100}` : ""}`);
  const banner = bill.test ? "Test · not a bill" : bill.cancelled ? "Cancelled" : undefined;
  return renderInvoice({
    order: {
      number: "",
      createdAt: bill.createdAt,
      items,
      address: { name: bill.buyer.name ?? "Cash sale", phone: bill.buyer.phone, line: bill.buyer.address, areaName: "", pin: "" },
      bill: { name: bill.buyer.name ?? "Cash sale", gstin: bill.buyer.gstin },
      paymentMethod: "wholesale",
      paymentStatus: "",
      orderStatus: "",
      subtotalPaise: bill.subtotalPaise,
      promotionDiscountPaise: bill.lessPaise,
      deliveryPaise: 0,
      totalPaise: bill.totalPaise,
    },
    seller: bill.seller,
    stateName: state ? `${state.name} (${state.code})` : "",
    number: bill.number,
    date: bill.createdAt,
    bill: look,
    facts,
    origin: getEnv().APP_ORIGIN,
    payment: { accountName: pay.accountName, bankName: pay.bankName, accountNumber: pay.accountNumber, ifsc: pay.ifsc, upiId: pay.upiId },
    extraNotes: [bill.returnOfNumber ? `Goods returned from bill ${bill.returnOfNumber}.` : null, balanceWords(bill), bill.note].filter((text): text is string => Boolean(text)),
    bar,
    trade: {
      heading: bill.kind === "return" ? "Credit note" : !bill.seller.gstin && bill.udhaarPaise ? "Cash/credit memo" : undefined,
      numberLabel: bill.kind === "return" ? "Credit note no." : undefined,
      banner,
      quantities,
      payment: paymentWords(bill),
      roundPaise: bill.roundPaise,
    },
  });
}

