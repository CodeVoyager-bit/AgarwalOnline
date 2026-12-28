import { billNumber } from "../commerce/bill";
import { AGARWAL, orderBillList, sellerOf } from "../commerce/bill-split";
import { istDate } from "../commerce/delivery";
import { inclusiveTax, type LineFacts } from "../documents/invoice";
import { factsOf } from "../documents/line-facts";
import type { GstRate } from "../tax/gst";
import type { TallySettings } from "./settings";
import type { EntryVoucher } from "./sheets";

/*
 * Agarwal's bills as Sales vouchers for TallyPrime (Alt+O → Transactions). No database here: service.ts
 * gathers the orders, this works out each voucher and writes the file. Every figure comes from the same
 * inclusiveTax() that printed the bill, so Tally and the bill agree to the paisa.
 */

export type TallyOrder = {
  _id: unknown;
  number: string;
  items: { variantId?: unknown; name: string; label: string; quantity: number; linePaise: number; billedBy?: unknown; billed?: LineFacts | null }[];
  address?: { name?: string } | null;
  bill?: { name?: string; gstin?: string; revision?: number | null; issuedAt?: Date | null; seller?: { gstin?: string } | null } | null;
  promotionDiscountPaise?: number | null;
  deliveryPaise?: number | null;
  totalPaise?: number | null;
  paymentMethod: string;
};
export type Voucher = {
  orderId: string;
  orderNumber: string;
  number: string;
  /** The bill's day in India, "2026-12-27". */
  date: string;
  buyer: string;
  gstin?: string;
  /** Where the money went: the cash or the bank ledger. */
  party: string;
  totalPaise: number;
  items: { name: string; quantity: number; paise: number; ledger: string }[];
  /** Delivery, CGST and SGST. */
  ledgers: { name: string; paise: number }[];
};
/** Something a bill waits for: a pack's name in Tally, or a ledger's. */
export type Missing = { pack: string; name: string } | { ledger: string };
export type Outcome =
  | { kind: "ready"; voucher: Voucher }
  | { kind: "waiting"; missing: Missing[] }
  /** The bill was given like this and can't be changed, so it can never go in a file. */
  | { kind: "by-hand"; reason: string }
  /** Every item was billed by a provider in its own name: not Agarwal's sale. */
  | { kind: "none" };

const LEDGER_NAMES = { sales: "Sales", cgst: "CGST", sgst: "SGST" } as const;

/** What becomes of an order's own bill (Agarwal's): a voucher, or why not. */
export function toVoucher(
  order: TallyOrder,
  settings: TallySettings,
  tallyNames: Map<string, string | undefined>,
  facts: Map<string, LineFacts>,
  paidBy: "cash" | "upi" | undefined,
): Outcome {
  const entry = orderBillList(order).find((bill) => bill.key === AGARWAL);
  if (!entry) return { kind: "none" };
  if (!order.bill?.seller?.gstin) return { kind: "by-hand", reason: "Given as a cash memo, before the shop’s GSTIN was saved" };
  const lines = order.items.filter((line) => sellerOf(line) === AGARWAL);
  const packed = lines.filter((line) => line.quantity > 0);
  if (!packed.length) return { kind: "by-hand", reason: "Only a delivery charge, with no items of ours" };
  const rates = lines.map((line) => factsOf(line, facts).gstRatePercent ?? null);
  const unrated = lines.filter((line, index) => line.quantity > 0 && rates[index] == null);
  if (unrated.length) return { kind: "by-hand", reason: `Given with no GST rate for ${unrated.map((line) => line.name).join(", ")}` };

  const missing: Missing[] = [];
  const ledger = (name: string | undefined, called: string) => {
    if (!name && !missing.some((item) => "ledger" in item && item.ledger === called)) missing.push({ ledger: called });
    return name ?? "";
  };
  const forRate = (kind: keyof typeof LEDGER_NAMES, rate: number) => ledger(settings[`${kind}${rate as GstRate}`], `${LEDGER_NAMES[kind]} at ${rate}%`);

  const tax = inclusiveTax(
    lines.map((line, index) => ({ linePaise: line.linePaise, rate: rates[index] })),
    entry.discountPaise,
    entry.deliveryPaise,
  );
  const items: Voucher["items"] = [];
  // a line that wasn't packed isn't a sale, but sharing out a coupon can leave it a stray paisa
  let stray = 0;
  lines.forEach((line, index) => {
    const paise = tax.rows[index].taxable;
    if (line.quantity <= 0) return void (stray += paise);
    const name = tallyNames.get(String(line.variantId));
    if (!name) missing.push({ pack: String(line.variantId), name: `${line.name}, ${line.label}` });
    items.push({ name: name ?? "", quantity: line.quantity, paise, ledger: forRate("sales", rates[index]!) });
  });
  if (stray) items.reduce((most, item) => (item.paise > most.paise ? item : most)).paise += stray;
  const ledgers: Voucher["ledgers"] = [];
  if (tax.delivery) ledgers.push({ name: ledger(settings.delivery, "Delivery charges"), paise: tax.delivery.taxable });
  for (const { rate, cgst, sgst } of tax.summary) {
    if (cgst) ledgers.push({ name: forRate("cgst", rate), paise: cgst });
    if (sgst) ledgers.push({ name: forRate("sgst", rate), paise: sgst });
  }
  // cash on delivery is cash unless it was paid by UPI at the door; that, and money paid online, is in the bank
  const party = order.paymentMethod === "cod" && paidBy !== "upi" ? ledger(settings.cash, "Cash") : ledger(settings.bank, "Bank");
  const sum = [...items, ...ledgers].reduce((total, part) => total + part.paise, 0);
  // Tally refuses a voucher that doesn't add up, and a bill that differs from the order needs a person to look
  if (sum !== entry.totalPaise || (lines.length === order.items.length && sum !== order.totalPaise))
    return { kind: "by-hand", reason: "Its items, offer and delivery don’t add up to its total" };
  if (missing.length) return { kind: "waiting", missing };
  return {
    kind: "ready",
    voucher: {
      orderId: String(order._id),
      orderNumber: order.number,
      number: billNumber(order as { number: string; bill?: { revision?: number | null } | null }),
      date: istDate(order.bill.issuedAt ?? new Date()),
      buyer: order.bill.name || order.address?.name || "Customer",
      gstin: order.bill.gstin || undefined,
      party,
      totalPaise: sum,
      items,
      ledgers,
    },
  };
}

/** Text for the file. Anything beyond plain ASCII goes as its number, so the file reads the same in any encoding. */
const text = (value: string) =>
  [...value.replace(/\s+/g, " ").trim()]
    .map((char) => {
      const code = char.codePointAt(0)!;
      if (code < 32) return "";
      if (code > 126 || "&<>\"'".includes(char)) return `&#${code};`;
      return char;
    })
    .join("");
const amount = (paise: number) => (paise / 100).toFixed(2);

/** In Tally's files a debit is "deemed positive" and its amount is negative; a credit the other way round. */
const side = (debit: number) => `<ISDEEMEDPOSITIVE>${debit > 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE>`;
const ledgerLine = (tag: string, name: string, debit: number, party = false) => `
     <${tag}>
      <LEDGERNAME>${text(name)}</LEDGERNAME>
      ${side(debit)}${party ? "\n      <ISPARTYLEDGER>Yes</ISPARTYLEDGER>" : ""}
      <AMOUNT>${amount(-debit)}</AMOUNT>
     </${tag}>`;
// ponytail: quantities carry no unit, so Tally uses the item's own; add a unit per pack if the trial import refuses them
const itemLine = ({ name, quantity, ledger }: Voucher["items"][number], debit: number) => `
     <ALLINVENTORYENTRIES.LIST>
      <STOCKITEMNAME>${text(name)}</STOCKITEMNAME>
      ${side(debit)}
      <RATE>${amount(Math.abs(debit) / quantity)}</RATE>
      <AMOUNT>${amount(-debit)}</AMOUNT>
      <ACTUALQTY>${quantity}</ACTUALQTY>
      <BILLEDQTY>${quantity}</BILLEDQTY>
      <ACCOUNTINGALLOCATIONS.LIST>
       <LEDGERNAME>${text(ledger)}</LEDGERNAME>
       ${side(debit)}
       <AMOUNT>${amount(-debit)}</AMOUNT>
      </ACCOUNTINGALLOCATIONS.LIST>
     </ALLINVENTORYENTRIES.LIST>`;

/** One Sales voucher in Tally's item-invoice form: the money is a debit, everything sold a credit. */
function voucherXml(voucher: Voucher, state: string) {
  const date = voucher.date.replaceAll("-", "");
  const buyer = text(voucher.buyer);
  return `
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <VOUCHER REMOTEID="agarwal-online-${text(voucher.orderId)}" VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">
     <DATE>${date}</DATE>
     <EFFECTIVEDATE>${date}</EFFECTIVEDATE>
     <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
     <VOUCHERNUMBER>${text(voucher.number)}</VOUCHERNUMBER>
     <PARTYLEDGERNAME>${text(voucher.party)}</PARTYLEDGERNAME>
     <PARTYNAME>${buyer}</PARTYNAME>
     <PARTYMAILINGNAME>${buyer}</PARTYMAILINGNAME>
     <BASICBUYERNAME>${buyer}</BASICBUYERNAME>
     <GSTREGISTRATIONTYPE>${voucher.gstin ? "Regular" : "Unregistered/Consumer"}</GSTREGISTRATIONTYPE>${
       voucher.gstin ? `\n     <PARTYGSTIN>${text(voucher.gstin)}</PARTYGSTIN>` : ""
     }
     <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>
     <STATENAME>${text(state)}</STATENAME>
     <PLACEOFSUPPLY>${text(state)}</PLACEOFSUPPLY>
     <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>
     <ISINVOICE>Yes</ISINVOICE>
     <NARRATION>Website order ${text(voucher.orderNumber)}</NARRATION>${ledgerLine("LEDGERENTRIES.LIST", voucher.party, voucher.totalPaise, true)}${voucher.ledgers
       .map(({ name, paise }) => ledgerLine("LEDGERENTRIES.LIST", name, -paise))
       .join("")}${voucher.items.map((item) => itemLine(item, -item.paise)).join("")}
    </VOUCHER>
    </TALLYMESSAGE>`;
}

/** An entry from one of the portal's own sheets, with the id its rows were saved under. */
export type SheetVoucher = EntryVoucher & { id: string };
/** Written as an invoice when it has stock items, and as a plain debit-and-credit entry when it doesn't. */
function entryXml(entry: SheetVoucher) {
  const date = entry.date.replaceAll("-", "");
  const type = text(entry.type);
  const view = `${entry.items.length ? "Invoice" : "Accounting"} Voucher View`;
  const tag = entry.items.length ? "LEDGERENTRIES.LIST" : "ALLLEDGERENTRIES.LIST";
  return `
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <VOUCHER REMOTEID="agarwal-online-entry-${text(entry.id)}" VCHTYPE="${type}" ACTION="Create" OBJVIEW="${view}">
     <DATE>${date}</DATE>
     <EFFECTIVEDATE>${date}</EFFECTIVEDATE>
     <VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>${entry.number ? `\n     <VOUCHERNUMBER>${text(entry.number)}</VOUCHERNUMBER>` : ""}${
       entry.reference ? `\n     <REFERENCE>${text(entry.reference)}</REFERENCE>\n     <REFERENCEDATE>${date}</REFERENCEDATE>` : ""
     }
     <PARTYLEDGERNAME>${text(entry.party)}</PARTYLEDGERNAME>
     <PERSISTEDVIEW>${view}</PERSISTEDVIEW>
     <ISINVOICE>${entry.items.length ? "Yes" : "No"}</ISINVOICE>
     <NARRATION>${text(entry.narration)}</NARRATION>${entry.postings
       .map(({ ledger, paise }) => ledgerLine(tag, ledger, paise, ledger === entry.party))
       .join("")}${entry.items.map((item) => itemLine(item, item.paise)).join("")}
    </VOUCHER>
    </TALLYMESSAGE>`;
}

/** The file Tally imports. Deliveries are local, so the shop's state is every bill's place of supply. */
export const tallyXml = (vouchers: Voucher[], state: string, entries: SheetVoucher[] = []) => `<ENVELOPE>
 <HEADER>
  <TALLYREQUEST>Import Data</TALLYREQUEST>
 </HEADER>
 <BODY>
  <IMPORTDATA>
   <REQUESTDESC>
    <REPORTNAME>Vouchers</REPORTNAME>
   </REQUESTDESC>
   <REQUESTDATA>${vouchers.map((voucher) => voucherXml(voucher, state)).join("")}${entries.map(entryXml).join("")}
   </REQUESTDATA>
  </IMPORTDATA>
 </BODY>
</ENVELOPE>
`;
