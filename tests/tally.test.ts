import { describe, expect, it } from "vitest";
import { inclusiveTax } from "../src/lib/documents/invoice";
import type { TallySettings } from "../src/lib/tally/settings";
import { tallyXml, toVoucher, type TallyOrder } from "../src/lib/tally/voucher";

const settings: TallySettings = {
  startDate: "2026-12-01",
  cash: "Cash",
  bank: "HDFC Bank",
  delivery: "Delivery Charges",
  sales0: "Sales Nil",
  sales5: "Sales 5%",
  cgst5: "CGST 2.5%",
  sgst5: "SGST 2.5%",
  sales18: "Sales 18%",
  cgst18: "CGST 9%",
  sgst18: "SGST 9%",
  sales40: undefined,
  cgst40: undefined,
  sgst40: undefined,
};
const names = new Map<string, string | undefined>([
  ["pen", "Pen & Ink Set"],
  ["toy", "Toy Car"],
  ["book", "Notebook 100pg"],
  ["new", undefined],
]);
type Line = TallyOrder["items"][number];
const line = (variantId: string, linePaise: number, gstRatePercent: number | undefined, more: Partial<Line> = {}): Line => ({
  variantId,
  name: variantId,
  label: "1 piece",
  quantity: 1,
  linePaise,
  billed: { mrpPaise: linePaise, gstRatePercent },
  ...more,
});
/** A delivered order: its total is what its lines, offer and delivery come to, unless a test says otherwise. */
const order = (items: Line[], more: Partial<TallyOrder> = {}): TallyOrder => ({
  _id: "64b000000000000000000001",
  number: "AGS-20261227-00012",
  items,
  address: { name: "Asha Patil" },
  // 11:30 at night on the 26th in London is already the 27th in India
  bill: { issuedAt: new Date("2026-12-26T23:30:00Z"), seller: { gstin: "27AAAAA0000A1Z5" } },
  promotionDiscountPaise: 0,
  deliveryPaise: 0,
  paymentMethod: "cod",
  totalPaise: items.reduce((sum, item) => sum + item.linePaise, 0) - (more.promotionDiscountPaise ?? 0) + (more.deliveryPaise ?? 0),
  ...more,
});
const ready = (made: TallyOrder, paidBy: "cash" | "upi" = "cash") => {
  const outcome = toVoucher(made, settings, names, new Map(), paidBy);
  if (outcome.kind !== "ready") throw Error(JSON.stringify(outcome));
  return outcome.voucher;
};
/** Every amount Tally adds up in a voucher, in paise: the ledgers and the stock lines (not their ledger split). */
const balance = (xml: string) =>
  [...xml.replace(/<ACCOUNTINGALLOCATIONS\.LIST>[\s\S]*?<\/ACCOUNTINGALLOCATIONS\.LIST>/g, "").matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce(
    (sum, [, value]) => sum + Math.round(Number(value) * 100),
    0,
  );

describe("a bill as a Tally voucher", () => {
  it("carries the bill's own figures, split over the ledgers of each GST rate", () => {
    const items = [line("pen", 11800, 18, { quantity: 2 }), line("toy", 10500, 5), line("book", 6000, 0)];
    const made = order(items, { promotionDiscountPaise: 1000, deliveryPaise: 3000 });
    const voucher = ready(made);
    const bill = inclusiveTax(items.map((item) => ({ linePaise: item.linePaise, rate: item.billed!.gstRatePercent! })), 1000, 3000);
    expect(voucher).toMatchObject({ number: "20261227-00012", date: "2026-12-27", buyer: "Asha Patil", party: "Cash", totalPaise: 30300 });
    expect(voucher.items.map(({ name, ledger, paise }) => [name, ledger, paise])).toEqual([
      ["Pen & Ink Set", "Sales 18%", bill.rows[0].taxable],
      ["Toy Car", "Sales 5%", bill.rows[1].taxable],
      ["Notebook 100pg", "Sales Nil", bill.rows[2].taxable],
    ]);
    const of = (name: string) => voucher.ledgers.find((ledger) => ledger.name === name)?.paise;
    expect(of("Delivery Charges")).toBe(bill.delivery!.taxable);
    expect([of("CGST 2.5%"), of("CGST 9%")]).toEqual([bill.summary[1].cgst, bill.summary[2].cgst]);
    expect((of("SGST 2.5%") ?? 0) + (of("SGST 9%") ?? 0)).toBe(bill.sgst);
    const xml = tallyXml([voucher], "Maharashtra");
    expect(balance(xml)).toBe(0);
    expect(xml).toContain("<AMOUNT>-303.00</AMOUNT>");
  });

  it("always adds up to the bill, whatever the prices, offer and delivery", () => {
    // a small fixed-seed generator: the same 500 bills every run
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const packs = ["pen", "toy", "book"];
    for (let run = 0; run < 500; run += 1) {
      const items = Array.from({ length: 1 + next(6) }, () => {
        const quantity = next(5);
        return line(packs[next(3)], quantity * (1 + next(99_999)), [0, 5, 18][next(3)], { quantity });
      });
      if (items.every((item) => !item.quantity)) continue;
      const gross = items.reduce((sum, item) => sum + item.linePaise, 0);
      const voucher = ready(order(items, { promotionDiscountPaise: next(2) ? next(gross) : 0, deliveryPaise: next(2) * 3000 }));
      expect(voucher.items).toHaveLength(items.filter((item) => item.quantity).length);
      expect(balance(tallyXml([voucher], "Maharashtra"))).toBe(0);
    }
  });

  it("puts cash in the cash ledger, and UPI or online payments in the bank's", () => {
    expect(ready(order([line("toy", 10500, 5)]), "cash").party).toBe("Cash");
    expect(ready(order([line("toy", 10500, 5)]), "upi").party).toBe("HDFC Bank");
    expect(ready(order([line("toy", 10500, 5)], { paymentMethod: "razorpay" })).party).toBe("HDFC Bank");
  });

  it("leaves out what a provider billed in its own name, with that bill's share of the offer", () => {
    const mixed = order([line("toy", 10000, 5), line("pen", 30000, 18, { billedBy: "provider-1" })], { promotionDiscountPaise: 4000, deliveryPaise: 3000 });
    const voucher = ready(mixed);
    expect(voucher.items.map((item) => item.name)).toEqual(["Toy Car"]);
    expect(voucher.totalPaise).toBe(10000 - 1000 + 3000);
    const theirs = order([line("pen", 30000, 18, { billedBy: "provider-1" })]);
    expect(toVoucher(theirs, settings, names, new Map(), "cash").kind).toBe("none");
  });

  it("waits for a Tally name or a ledger, and says which", () => {
    const outcome = toVoucher(order([line("new", 5000, 40), line("toy", 10500, 5)]), { ...settings, cash: undefined }, names, new Map(), "cash");
    expect(outcome).toEqual({
      kind: "waiting",
      missing: [{ pack: "new", name: "new, 1 piece" }, { ledger: "Sales at 40%" }, { ledger: "CGST at 40%" }, { ledger: "SGST at 40%" }, { ledger: "Cash" }],
    });
  });

  it("leaves a bill that can't be right for a person", () => {
    const reason = (made: TallyOrder) => {
      const outcome = toVoucher(made, settings, names, new Map(), "cash");
      return outcome.kind === "by-hand" ? outcome.reason : outcome.kind;
    };
    expect(reason(order([line("toy", 10500, undefined)]))).toMatch(/no GST rate for toy/);
    expect(reason(order([line("toy", 10500, 5)], { bill: { issuedAt: new Date(), seller: {} } }))).toMatch(/cash memo/);
    expect(reason(order([line("toy", 10500, 5)], { totalPaise: 10400 }))).toMatch(/add up/);
    expect(reason(order([line("pen", 30000, 18, { billedBy: "provider-1" })], { deliveryPaise: 3000 }))).toMatch(/Only a delivery/);
  });

  it("writes a file any encoding reads the same, with a business buyer's GSTIN and a re-issued number", () => {
    const made = order([line("pen", 11800, 18)], {
      bill: { name: "आशा <Stores> & Sons", gstin: "27AAAAA0000A1Z5", revision: 1, issuedAt: new Date("2026-12-27T05:00:00Z"), seller: { gstin: "27AAAAA0000A1Z5" } },
    });
    const xml = tallyXml([ready(made)], "Maharashtra");
    expect(xml).toMatch(/^[\x09\x0a\x20-\x7e]*$/);
    expect(xml).toContain("&#2310;&#2358;&#2366; &#60;Stores&#62; &#38; Sons");
    expect(xml).toContain("<STOCKITEMNAME>Pen &#38; Ink Set</STOCKITEMNAME>");
    expect(xml).toContain("<PARTYGSTIN>27AAAAA0000A1Z5</PARTYGSTIN>");
    expect(xml).toContain("<GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>");
    expect(xml).toContain("<VOUCHERNUMBER>20261227-00012R1</VOUCHERNUMBER>");
    expect(xml).toContain("<DATE>20261227</DATE>");
    expect(xml.match(/<(?!\/)[A-Z]/g)).toHaveLength(xml.match(/<\/[A-Z]/g)!.length);
  });
});
