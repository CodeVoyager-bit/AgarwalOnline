import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, User } from "../src/lib/db/models";
import { SystemSetting } from "../src/lib/commerce/models";
import { addRows, addSheet, openEntries, openSheet, removeSheet, saveRows, saveSheet, sentEntries, tallySheets } from "../src/lib/tally/book";
import { addTallyNames, saveTallyLists, tallyLists } from "../src/lib/tally/lists";
import { TallyRow } from "../src/lib/tally/models";
import { makeTallyFile, tallyFile, tallyHome, undoTallyFile } from "../src/lib/tally/service";
import { saveTallySettings } from "../src/lib/tally/settings";

const uri = process.env.TEST_MONGODB_URI;
const id = () => String(new mongoose.Types.ObjectId());
describe.skipIf(!uri)("The Tally portal's own sheets", () => {
  let accountant: string, admin: string;
  const line = (day: string, out: string, details: string, more = {}) => ({ date: `${day}-12-2026`, out, details, ...more });
  const row = (cells: Record<string, string>, at = 1) => ({ id: id(), at, cells });

  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    for (const model of [User, AuditLog, SystemSetting, TallyRow]) await model.init();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    accountant = String((await User.create({ name: "Ravi", phone: "9000000711", email: "r@x.test", roles: ["customer"], tallyAccessAt: new Date() }))._id);
    admin = String((await User.create({ name: "Admin", phone: "9000000712", email: "a@x.test", roles: ["customer", "admin"] }))._id);
    await saveTallySettings(accountant, { startDate: "2026-12-01", cash: "Cash", bank: "HDFC Bank" });
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("is only for whoever has Tally", async () => {
    for (const refused of [
      () => saveRows(admin, "bank", { set: [], remove: [] }),
      () => addRows(admin, "bank", { rows: [line("05", "10", "x")], heads: {} }),
      () => addSheet(admin, { template: "bank", name: "Mine" }),
      () => removeSheet(admin, "bank"),
      () => saveTallyLists(admin, { ledgers: [], items: [] }),
      () => makeTallyFile(admin),
      () => undoTallyFile(admin, new Date()),
    ])
      await expect(refused()).rejects.toThrow("FORBIDDEN");
    const [bank] = await tallySheets();
    await expect(saveSheet(admin, bank)).rejects.toThrow("FORBIDDEN");
  });

  it("starts with sheets for the usual work, and takes the owner's own kinds", async () => {
    expect((await tallySheets()).map((sheet) => sheet.name)).toEqual(["Bank statement", "Purchase bills", "Counter sales", "Sales returns", "Purchase returns"]);
    const made = await addSheet(accountant, { template: "own", name: "New" });
    expect(made).toBe("new-2");
    expect(await addSheet(accountant, { template: "bank", name: "भाडे" })).toBe("sheet");
    const sheet = (await tallySheets()).find((each) => each.id === made)!;
    if (sheet.layout !== "simple") throw Error();
    await saveSheet(accountant, { ...sheet, name: "Rent", lines: [{ ...sheet.lines[0], ledger: "Rent" }, sheet.lines[1]] });
    await saveRows(accountant, made, { set: [row({ date: "01-12-2026", afrom: "9000", other: "dropped" })], remove: [] });
    expect((await openSheet(made))!.rows[0].cells).toEqual({ date: "01-12-2026", afrom: "9000" });
    expect((await openEntries()).sheets.at(-2)!.entries[0].voucher).toMatchObject({ type: "Payment", party: "Rent", totalPaise: 900000 });
    await expect(removeSheet(accountant, made)).rejects.toThrow("1 row that isn’t in a file");
    await expect(saveSheet(accountant, { ...sheet, lines: [sheet.lines[0]] })).rejects.toThrow("at least two lines");
  });

  it("puts each ready entry in one file, exactly as it was, and takes a file back", async () => {
    const [good, unready] = [row(line("05", "500", "Rent Dec", { ledger: "Rent" })), row(line("06", "20", "Unknown"), 2)];
    await saveRows(accountant, "bank", { set: [good, unready], remove: [] });
    expect((await tallyHome()).parts.find((part) => part.id === "bank")).toMatchObject({ ready: 1, unfinished: 1, totalPaise: 50000 });
    // only the parts chosen
    await expect(makeTallyFile(accountant, ["website", "purchases"])).rejects.toThrow("Nothing is ready");
    const { fileAt, entries } = await makeTallyFile(accountant, ["bank"]);
    expect(entries).toBe(1);
    const first = (await tallyFile(accountant, fileAt))!;
    expect(first.xml).toContain(`REMOTEID="agarwal-online-entry-${good.id}" VCHTYPE="Payment"`);
    expect(first.name).toMatch(/-1-entries\.xml$/);
    await expect(makeTallyFile(accountant)).rejects.toThrow("Nothing is ready");

    // in a file it can't be changed or deleted any more, and the file never changes with the setup
    await expect(saveRows(accountant, "bank", { set: [{ ...good, cells: line("05", "900", "Rent Dec", { ledger: "Rent" }) }], remove: [] })).rejects.toThrow("just gone in a file");
    await saveRows(accountant, "bank", { set: [], remove: [good.id] });
    await saveSheet(accountant, { ...(await tallySheets())[0], ledger: "SBI" });
    expect(await tallyFile(accountant, fileAt)).toEqual(first);
    expect((await sentEntries("bank", "rent d")).rows.map((entry) => entry.id)).toEqual([good.id]);
    expect((await sentEntries("bank", "(")).total).toBe(0);

    await undoTallyFile(accountant, fileAt);
    expect(await tallyFile(accountant, fileAt)).toBeNull();
    expect((await openSheet("bank"))!.rows.map((each) => each.id)).toEqual([good.id, unready.id]);
    await expect(undoTallyFile(accountant, fileAt)).rejects.toThrow("already been taken back");
    expect((await tallyFile(accountant, (await makeTallyFile(accountant)).fileAt))!.xml).toContain("<LEDGERNAME>SBI</LEDGERNAME>");
  });

  it("never puts an entry in two files when two people press at once", async () => {
    await saveRows(accountant, "bank", { set: Array.from({ length: 30 }, (_, n) => row(line("05", String(n + 1), `Bill ${n}`, { ledger: "Rent" }), n)), remove: [] });
    const made = await Promise.allSettled([makeTallyFile(accountant), makeTallyFile(accountant)]);
    expect(made.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await tallyHome()).files).toMatchObject([{ count: 30, first: "2026-12-05", last: "2026-12-05" }]);
  });

  it("leaves out what an overlapping statement repeats, but not two real lines alike", async () => {
    const tea = line("05", "20", "UPI-TEA STALL");
    const first = await addRows(accountant, "bank", { rows: [tea, tea, line("05", "500", "RENT")], heads: { out: "Withdrawal Amt." } });
    expect([first.rows.length, first.skipped]).toEqual([3, 0]);
    expect((await tallySheets())[0].heads).toEqual({ out: "Withdrawal Amt." });
    // someone chose the ledger, and it went in a file; the line is still known
    await saveRows(accountant, "bank", { set: [{ ...first.rows[2], cells: { ...first.rows[2].cells, ledger: "Rent" } }], remove: [] });
    await makeTallyFile(accountant);
    const second = await addRows(accountant, "bank", { rows: [tea, tea, line("05", "500", "RENT"), line("06", "20", "UPI-TEA STALL")], heads: { out: "Withdrawal Amt." } });
    expect([second.rows.map((each) => each.cells.date), second.skipped]).toEqual([["06-12-2026"], 3]);
    // and what was chosen before is offered for the next one
    expect((await openSheet("bank"))!.before).toEqual([["rent", "Rent"]]);

    const bill = (number: string) => [{ date: "05-12-2026", party: "Classmate", number, item: "Pen", qty: "1", price: "5", gst: "5" }, { item: "Book", qty: "1", price: "9", gst: "0" }];
    await addRows(accountant, "purchases", { rows: bill("1"), heads: {} });
    const more = await addRows(accountant, "purchases", { rows: [...bill("1"), ...bill("2")], heads: {} });
    expect([more.rows.map((each) => each.cells.number ?? each.cells.item), more.skipped]).toEqual([["2", "Book"], 2]);
    expect((await openSheet("purchases"))!.itemGst).toEqual(expect.arrayContaining([["pen", "5"], ["book", "0"]]));
  });

  it("warns about names Tally doesn't have, once its list is here", async () => {
    await saveRows(accountant, "bank", { set: [row(line("05", "500", "Rent", { ledger: "Rent" }))], remove: [] });
    expect((await tallyHome()).unknown.ledgers).toEqual([]);
    await saveTallyLists(accountant, { ledgers: [{ name: "HDFC Bank", group: "Bank Accounts" }, { name: "HDFC bank" }, { name: "SBI", group: "Bank Accounts" }], items: [] });
    expect((await tallyLists()).ledgers).toHaveLength(2);
    expect((await tallyHome()).unknown.ledgers).toEqual(["Rent"]);
    await addTallyNames(accountant, { ledgers: [{ name: "Rent" }] });
    expect((await tallyHome()).unknown.ledgers).toEqual([]);
    // a ledger in a bank group makes a transfer to it a contra
    await saveRows(accountant, "bank", { set: [row(line("06", "10", "Own transfer", { ledger: "SBI" }), 2)], remove: [] });
    expect((await openEntries()).sheets[0].entries[1].voucher?.type).toBe("Contra");
  });
});
