import { describe, expect, it } from "vitest";
import { readTable, readTextTable } from "../src/lib/read-table";
import { xlsx } from "../src/lib/xlsx";
import { findColumns, rowsFrom } from "../src/lib/tally/import";
import { namesFromXml } from "../src/lib/tally/names";
import { checkEntry, checkSheet, detailsKey, fromTemplate, groupRows, parseDay, parsePaise, sheetSchema, suggestLedger, tidy, type Row, type TallySheet } from "../src/lib/tally/sheets";
import { tallyXml } from "../src/lib/tally/voucher";

/** Compressed by another program, with shared strings, a sheet that isn't sheet1 and an empty row. */
const PACKED = "UEsDBBQAAAAIAHONnF3HHBc8CgAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLMJqSxILda3AwBQSwMEFAAAAAgAc42cXTSKE2JPAAAAYwAAAA8AAAB4bC93b3JrYm9vay54bWyzKc8vyk7Kz89WqMjNySu2KrJVKlKysynOSE0tKYbSCnmJuam2SsEliSWpual5JUoKYGHPFFslQyWFIqtMIKPIM8VYSd/ORh+mUx9msB0AUEsDBBQAAAAIAHONnF2vLow6SwAAAIQAAAAaAAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHOzCUrNSSzJzM8rzsgsKLazQeYqeKbYKhV5phgqKYQkFqWnltgqFZdU5qQW61Xk5ijpY1dsjFBcnl+UXZyRmlpSrA+mzGH69FEtBQBQSwMEFAAAAAgAc42cXb0vZl9dAAAAgwAAABQAAAB4bC9zaGFyZWRTdHJpbmdzLnhtbLMpLi6xsynOtLMpsXNJLEm10Qdy9UF8EC4CCfslFkFEiyACChW5OVbFBYnJqbZKBUWpxalFZalKdkWJJZn5eQpwlXAzSuxCUhMV1BJzC6wVivMSk7OLEXbog2wHAFBLAwQUAAAACABzjZxdnPtoH5cAAAAsAQAAGAAAAHhsL3dvcmtzaGVldHMvc2hlZXQ3LnhtbF2QUQ6DIAyGr0J6gFXE+VSazHmDncAZkpEtmgDR6wuyMN0Tha/l+1NaZ/f2L2MC0370QxiY3LwKp0EC05iKmwQRNPh4X7giXJhw/LLuyOSZ9ZnZ6WMn8wgu9ljPFLg3TxsIoxXTQxrAKC3mGrDUqqRQILyGZjc1rWr/bJ06JKnP7J5nZfo3R1M5cF1drqU1Z8DDJvC3oA1QSwECFAMUAAAACABzjZxdxxwXPAoAAAAIAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAIAHONnF00ihNiTwAAAGMAAAAPAAAAAAAAAAAAAACAATsAAAB4bC93b3JrYm9vay54bWxQSwECFAMUAAAACABzjZxdry6MOksAAACEAAAAGgAAAAAAAAAAAAAAgAG3AAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwECFAMUAAAACABzjZxdvS9mX10AAACDAAAAFAAAAAAAAAAAAAAAgAE6AQAAeGwvc2hhcmVkU3RyaW5ncy54bWxQSwECFAMUAAAACABzjZxdnPtoH5cAAAAsAQAAGAAAAAAAAAAAAAAAgAHJAQAAeGwvd29ya3NoZWV0cy9zaGVldDcueG1sUEsFBgAAAAAFAAUATgEAAJYCAAAAAA==";
const rate = (percent: number) => ({ goods: `Purchase ${percent}%`, cgst: `Input CGST ${percent / 2}%`, sgst: `Input SGST ${percent / 2}%`, igst: `Input IGST ${percent}%` });
const change = (sheet: TallySheet, more: object) => sheetSchema.parse({ ...sheet, ...more });
const purchases = change(fromTemplate("purchases", "purchases", "Purchases", {}), { rates: { 0: rate(0), 5: rate(5), 18: rate(18), 40: rate(40) }, roundOff: "Round Off" });
const bank = fromTemplate("bank", "bank", "Bank", { bank: "HDFC Bank" });
const cash = new Set(["hdfc bank", "cash"]);
const good = (sheet: TallySheet, ...rows: Row[]) => {
  const { voucher, problems } = checkEntry(sheet, rows, cash);
  if (!voucher) throw Error(JSON.stringify(problems));
  return voucher;
};
const said = (sheet: TallySheet, ...rows: Row[]) => checkEntry(sheet, rows, cash).problems.map((problem) => problem.text);
/** Every amount Tally adds up in the file, in paise: ledgers and stock lines, not the stock lines' ledger split. */
const balance = (xml: string) =>
  [...xml.replace(/<ACCOUNTINGALLOCATIONS\.LIST>[\s\S]*?<\/ACCOUNTINGALLOCATIONS\.LIST>/g, "").matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((sum, [, value]) => sum + Math.round(Number(value) * 100), 0);

describe("what people type", () => {
  it("reads dates as India writes them, and Tally's short ones", () => {
    for (const typed of ["5/12/2026", "05-12-26", "5.12.2026", "2026-12-05", "05-Dec-2026", "5 Dec 26", "05/12/2026 14:03:11", "46361"]) expect(parseDay(typed), typed).toBe("2026-12-05");
    expect(parseDay("31-02-2026")).toBeNull();
    expect(parseDay("5")).toBeNull();
    expect(parseDay("5", "2026-12-20")).toBe("2026-12-05");
    // in January, "28/12" is last month
    expect(parseDay("28/12", "2027-01-04")).toBe("2026-12-28");
    expect(tidy("date", "5 dec", "2026-12-20")).toBe("05-12-2026");
  });
  it("reads amounts with commas, rupee signs and Dr or Cr", () => {
    expect(["₹1,20,500.50", "Rs. 500", "500.00 Cr", ".5", "-20"].map((typed) => parsePaise(typed))).toEqual([12050050, 50000, 50000, 50, -2000]);
    expect(parsePaise("")).toBeNull();
    expect(parsePaise("12a")).toBeNaN();
    expect([tidy("money", "1,250.00"), tidy("money", "99.5"), tidy("gst", "0.18"), tidy("gst", "5%"), tidy("place", "Maharashtra"), tidy("place", "Gujarat")]).toEqual(["1250", "99.50", "18", "5", "", "Other state"]);
  });
});

describe("rows as Tally entries", () => {
  it("makes a bank line a payment, a receipt, or a contra between the shop's own accounts", () => {
    const out = good(bank, { date: "05-12-2026", details: "UPI-AMAZON-1234", ref: "991", out: "500", ledger: "Office Expenses" });
    expect(out).toMatchObject({ type: "Payment", date: "2026-12-05", party: "Office Expenses", narration: "UPI-AMAZON-1234 - Ref 991", totalPaise: 50000 });
    expect(out.postings).toEqual([{ ledger: "Office Expenses", paise: 50000 }, { ledger: "HDFC Bank", paise: -50000 }]);
    expect(good(bank, { date: "05-12-2026", in: "80", ledger: "Interest" })).toMatchObject({ type: "Receipt", postings: [{ ledger: "Interest", paise: -8000 }, { ledger: "HDFC Bank", paise: 8000 }] });
    expect(good(bank, { date: "05-12-2026", in: "9000", ledger: "Cash" }).type).toBe("Contra");
    expect(said(bank, { date: "05-12-2026", out: "5", in: "5", ledger: "Cash" })).toEqual(["A row is money out or money in, not both"]);
    // a guess is never sent until someone has looked at it
    expect(said(bank, { date: "05-12-2026", out: "5", ledger: "Rent", guess: "1" })).toEqual(["Suggested from last time: accept it or change it"]);
  });

  it("works out a purchase bill over its rates, with the supplier's round off", () => {
    const rows: Row[] = [
      { date: "05-12-2026", party: "Classmate Traders", number: "CT/101", item: "Pen", qty: "10", price: "10", gst: "18", total: "171" },
      { item: "Notebook", qty: "2", price: "25", gst: "5" },
    ];
    expect(groupRows(purchases, [...rows, {}, { ...rows[0], number: "CT/102" }])).toEqual([[0, 1], [3]]);
    // 100 + 9 + 9, and 50 + 1.25 + 1.25: 170.50, billed as 171
    const bill = good(purchases, ...rows);
    expect(bill).toMatchObject({ type: "Purchase", reference: "CT/101", number: undefined, totalPaise: 17100 });
    expect(bill.items).toEqual([
      { name: "Pen", quantity: 10, paise: 10000, ledger: "Purchase 18%" },
      { name: "Notebook", quantity: 2, paise: 5000, ledger: "Purchase 5%" },
    ]);
    expect(bill.postings).toEqual([
      { ledger: "Classmate Traders", paise: -17100 },
      { ledger: "Input CGST 9%", paise: 900 },
      { ledger: "Input SGST 9%", paise: 900 },
      { ledger: "Input CGST 2.5%", paise: 125 },
      { ledger: "Input SGST 2.5%", paise: 125 },
      { ledger: "Round Off", paise: 50 },
    ]);
    expect(said(purchases, { ...rows[0], total: "200" })).toEqual(["The items and GST come to ₹118, not ₹200"]);
    expect(said(purchases, { ...rows[0], gst: "12", total: "" })).toEqual(["GST is 0, 5, 18, 40%"]);
    // from another state it is IGST
    expect(good(purchases, { ...rows[0], total: "", place: "Other state" }).postings).toEqual([{ ledger: "Classmate Traders", paise: -11800 }, { ledger: "Input IGST 18%", paise: 1800 }]);
    expect(said(fromTemplate("purchases", "bare", "Bare", {}), { ...rows[0], total: "" })).toEqual([
      "Setup has no ledger for purchases at 18%",
      "Setup has no ledger for CGST at 9%",
      "Setup has no ledger for SGST at 9%",
    ]);
  });

  it("turns the sides round for goods sent back, and stops the same supplier bill twice", () => {
    const row = { date: "05-12-2026", party: "Classmate Traders", number: "CT/101", item: "Pen", qty: "1", price: "100", gst: "18" };
    const back = good(change(purchases, { direction: "purchase-return", voucherType: "Debit Note" }), row);
    expect([back.type, back.postings[0].paise, back.items[0].paise]).toEqual(["Debit Note", 11800, -10000]);
    const problems = (rows: Row[], given: string[] = []) => checkSheet(purchases, rows, cash, new Set(given)).map((entry) => entry.problems.map((problem) => problem.text));
    expect(problems([row, { ...row, date: "06-12-2026" }])).toEqual([[], ["This supplier’s bill is already in this sheet"]]);
    expect(problems([row], ["classmate traders|ct/101|2026"])).toEqual([["This supplier’s bill is already in a file"]]);
    // the next tax year may start its numbers again
    expect(problems([row], ["classmate traders|ct/101|2025"])).toEqual([[]]);
  });

  it("puts a day's counter sales in one entry, and GST inside an amount in its own ledgers", () => {
    const counter = fromTemplate("counter", "counter", "Counter", { cash: "Cash", bank: "HDFC Bank" });
    expect(good(counter, { date: "05-12-2026", acash: "1500", aupi: "2300.50" })).toMatchObject({
      type: "Sales",
      narration: "Counter sales",
      totalPaise: 380050,
      postings: [{ ledger: "Cash", paise: 150000 }, { ledger: "HDFC Bank", paise: 230050 }, { ledger: "Counter Sales", paise: -380050 }],
    });
    expect(good(counter, { date: "05-12-2026", aupi: "10" }).postings).toHaveLength(2);
    expect(said(counter, { date: "05-12-2026" })).toEqual(["Type the amount"]);
    const taxed = change(counter, {
      lines: [
        { key: "a", side: "dr", ledger: "Cash", amount: "typed" },
        { key: "b", side: "cr", ledger: "CGST 9%", amount: "gst", rate: 18 },
        { key: "c", side: "cr", ledger: "SGST 9%", amount: "gst", rate: 18 },
        { key: "d", side: "cr", ledger: "", label: "Sold", amount: "balance" },
      ],
    });
    expect(good(taxed, { date: "05-12-2026", aa: "118", ld: "Sales 18%" }).postings.map(({ paise }) => paise)).toEqual([11800, -900, -900, -10000]);
  });

  it("takes any debits and credits that balance", () => {
    const journal = fromTemplate("journal", "journal", "Journal", {});
    const rows: Row[] = [{ date: "31-12-2026", ledger: "Salaries", dr: "10000" }, { ledger: "PF Payable", cr: "1200" }, { ledger: "Salary Payable", cr: "8800" }];
    expect(good(journal, ...rows).postings.map(({ paise }) => paise)).toEqual([1000000, -120000, -880000]);
    expect(said(journal, ...rows.slice(0, 2))).toEqual(["Debit and credit differ by ₹8,800"]);
  });

  it("always writes entries that balance, whatever is typed", () => {
    let seed = 11;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let run = 0; run < 400; run += 1) {
      const direction = ["purchase", "sales", "sales-return", "purchase-return"][next(4)];
      const stock = next(2) === 1;
      const rows = Array.from({ length: 1 + next(5) }, (_, index) => ({
        ...(index ? {} : { date: "05-12-2026", party: "Someone", number: "7" }),
        ...(stock ? { item: "Thing", qty: String(1 + next(40)), price: String((1 + next(99_999)) / 100), disc: String(next(60)) } : { amount: String((1 + next(999_999)) / 100) }),
        gst: String([0, 5, 18, 40][next(4)]),
        ...(run % 3 ? {} : { place: "Other state" }),
      }));
      const { voucher, problems } = checkEntry(change(purchases, { direction, stock }), rows as Row[]);
      // a paisa with half off can be nothing at all
      if (!voucher) expect(problems.every((problem) => /before GST/.test(problem.text)), JSON.stringify(problems)).toBe(true);
      else expect(balance(tallyXml([], "Maharashtra", [{ ...voucher, id: "x" }]))).toBe(0);
    }
  });

  it("writes invoices for stock, plain entries for the rest, and debits as Tally has them", () => {
    const bill = good(purchases, { date: "05-12-2026", party: "A & Sons", number: "9", item: "Pen", qty: "4", price: "25", gst: "0" });
    const pay = good(bank, { date: "06-12-2026", out: "500", ledger: "Rent", details: "Dec" });
    const xml = tallyXml([], "Maharashtra", [{ ...bill, id: "one" }, { ...pay, id: "two" }]).replace(/>\s+</g, "><");
    expect(xml).toContain('<VOUCHER REMOTEID="agarwal-online-entry-one" VCHTYPE="Purchase" ACTION="Create" OBJVIEW="Invoice Voucher View"><DATE>20261205</DATE>');
    expect(xml).toContain("<REFERENCE>9</REFERENCE><REFERENCEDATE>20261205</REFERENCEDATE>");
    expect(xml).toContain("<STOCKITEMNAME>Pen</STOCKITEMNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><RATE>25.00</RATE><AMOUNT>-100.00</AMOUNT><ACTUALQTY>4</ACTUALQTY>");
    expect(xml).toContain("<LEDGERENTRIES.LIST><LEDGERNAME>A &#38; Sons</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>100.00</AMOUNT>");
    expect(xml).toContain('VCHTYPE="Payment" ACTION="Create" OBJVIEW="Accounting Voucher View"');
    expect(xml).toContain("<ALLLEDGERENTRIES.LIST><LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>500.00</AMOUNT></ALLLEDGERENTRIES.LIST>");
    expect(xml.match(/<(?!\/)[A-Z]/g)).toHaveLength(xml.match(/<\/[A-Z]/g)!.length);
  });
});

describe("bank statements and Excel files", () => {
  const read = (text: string) => {
    const table = readTextTable(text);
    const { header, map } = findColumns(table, bank);
    return rowsFrom(table, header, map, bank);
  };
  it("finds the columns under the bank's address, and skips what isn't a line", () => {
    const hdfc = `HDFC BANK Ltd.,,,,,,
Account No :,501000,,,,,
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/26,OPENING BALANCE,,,,,"5,000.00"
05/12/26,"UPI-RAMESH K-ramesh@ok-HDFC0001-6123-Payment",0000612,05/12/26,"1,500.00",,"3,500.00"
06/12/26,NEFT CR-RAZORPAY,N123,06/12/26,,250.00,"3,750.00"
STATEMENT SUMMARY :-,,,,,,`;
    expect(read(hdfc)).toEqual({
      rows: [
        { date: "05-12-2026", details: "UPI-RAMESH K-ramesh@ok-HDFC0001-6123-Payment", ref: "0000612", out: "1500" },
        { date: "06-12-2026", details: "NEFT CR-RAZORPAY", ref: "N123", in: "250" },
      ],
      left: 2,
    });
    const sbi = "Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance\n5 Dec 2026\t5 Dec 2026\tTO TRANSFER\t77\t 40.00 \t \t10.00";
    expect(read(sbi).rows).toEqual([{ date: "05-12-2026", details: "TO TRANSFER", ref: "77", out: "40" }]);
    const axis = "Tran Date,CHQNO,PARTICULARS,DR,CR,BAL\n05-12-2026,,Interest,,12.00,90";
    expect(read(axis).rows).toEqual([{ date: "05-12-2026", details: "Interest", in: "12" }]);
  });
  it("reads one amount column with Dr or Cr beside it, in it, or a minus sign", () => {
    const rows = [{ date: "05-12-2026", details: "Rent", out: "900" }, { date: "06-12-2026", details: "Sale", in: "70" }];
    expect(read("Sl. No.,Transaction Date,Description,Amount,Dr / Cr,Balance\n1,05/12/2026,Rent,900.00,DR,1\n2,06/12/2026,Sale,70,CR,1").rows).toEqual(rows);
    expect(read("Date,Description,Amount (INR)\n05/12/2026,Rent,900.00 Dr\n06/12/2026,Sale,70 Cr").rows).toEqual(rows);
    expect(read("Date,Description,Amount\n05/12/2026,Rent,-900\n06/12/2026,Sale,70").rows).toEqual(rows);
  });
  it("reads Excel files, its own and other programs', and says what it can't read", async () => {
    expect(await readTable(new Uint8Array(Buffer.from(PACKED, "base64")))).toEqual([["Date", "Narration ", "", "Debit"], ["46361", "Tea & snacks", "", "120.5"]]);
    const own = [["Date", "Supplier"], ["05-12-2026", "A & \"B\" <आशा>"]];
    expect(await readTable(new Uint8Array(xlsx([{ name: "Bills", rows: own }])))).toEqual(own);
    await expect(readTable(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow("old Excel file");
  });
  it("matches a purchase register's columns, and remembers odd ones by their heading", () => {
    const table = readTextTable("Invoice Date,Party Name,Invoice No,Product,Quantity,Rate,GST Rate,Taxable Value,Total Amount\n05/12/2026,Classmate,7,Pen,2,50,18%,100,118");
    const { header, map } = findColumns(table, purchases);
    expect(rowsFrom(table, header, map, purchases).rows).toEqual([{ date: "05-12-2026", party: "Classmate", number: "7", item: "Pen", qty: "2", price: "50", gst: "18", amount: "100", total: "118" }]);
    const odd = change(bank, { heads: { ledger: "Mera Khata" } });
    expect(findColumns([["Date", "Mera khata", "Debit"]], odd).map).toEqual({ date: 0, ledger: 1, out: 2 });
  });
  it("suggests the ledger the same person had before, and follows a rule without asking", () => {
    const [one, two] = ["UPI-RAMESH K-ramesh@ok-HDFC0001-6123-Payment", "UPI-RAMESH K-ramesh@ok-HDFC0001-9987-Payment"];
    expect(detailsKey(one)).toBe(detailsKey(two));
    const before = new Map([[detailsKey(one), "Ramesh (Tempo)"]]);
    expect(suggestLedger(two, [], before)).toEqual({ ledger: "Ramesh (Tempo)", guess: true });
    expect(suggestLedger(two, [{ words: "ramesh k", ledger: "Transport" }], before)).toEqual({ ledger: "Transport", guess: false });
    expect(suggestLedger("12345", [], new Map([["", "Wrong"]]))).toBeNull();
  });
});

it("reads ledgers with their main groups, and stock items, from Tally's export", () => {
  const xml = `<ENVELOPE><GROUP NAME="Bank Accounts" RESERVEDNAME="Bank Accounts"><PARENT TYPE="String">Current Assets</PARENT></GROUP>
<GROUP NAME="Current Assets"><PARENT>&#4; Primary</PARENT></GROUP><GROUP NAME="Mumbai Banks"><PARENT>Bank Accounts</PARENT></GROUP>
<LEDGER NAME="HDFC &amp; Co" RESERVEDNAME=""><PARENT TYPE="String">Bank Accounts</PARENT></LEDGER><LEDGER NAME="SBI"><PARENT>Mumbai Banks</PARENT></LEDGER><LEDGER NAME="Rent"><PARENT>Indirect Expenses</PARENT></LEDGER>
<STOCKITEM NAME="Pen &quot;Blue&quot;" RESERVEDNAME=""><PARENT/></STOCKITEM></ENVELOPE>`;
  const found = namesFromXml(xml);
  expect(found.ledgers).toEqual([{ name: "HDFC & Co", group: "Bank Accounts" }, { name: "SBI", group: "Bank Accounts" }, { name: "Rent", group: "Indirect Expenses" }]);
  expect(found.items).toEqual([{ name: 'Pen "Blue"' }]);
});
