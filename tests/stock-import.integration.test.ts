import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, Category, InventoryItem, Product, ProductVariant, User } from "../src/lib/db/models";
import { InventoryMovement, SystemSetting } from "../src/lib/commerce/models";
import { ApprovalRequest } from "../src/lib/governance/models";
import { applyStockImport, planStockImport, stockSheet } from "../src/lib/inventory/import";
import { parseCsv } from "../src/lib/inventory/csv";

const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)("Stock from a spreadsheet", () => {
  let admin: string, owner: string, rider: string;
  const onHand = async (sku: string) => {
    const variant = await ProductVariant.findOne({ sku });
    return (await InventoryItem.findOne({ variantId: variant._id })).onHand as number;
  };
  const sheet = (...rows: string[]) => ["sku,count,change,reason", ...rows].join("\n");

  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    for (const model of [User, Category, Product, ProductVariant, InventoryItem, InventoryMovement, ApprovalRequest, AuditLog, SystemSetting])
      await model.init();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    admin = String((await User.create({ name: "Staff", phone: "9000000401", roles: ["customer", "admin"] }))._id);
    owner = String((await User.create({ name: "Owner", phone: "9000000402", roles: ["customer", "super-admin"] }))._id);
    rider = String((await User.create({ name: "Rider", phone: "9000000403", roles: ["customer", "delivery"] }))._id);
    const category = await Category.create({ slug: "paper", name: { en: "Paper", mr: "कागद" } });
    const product = await Product.create({
      slug: "notebook",
      name: { en: "Notebook", mr: "वही" },
      description: { en: "Notebook", mr: "वही" },
      categoryId: category._id,
      categorySlug: "paper",
      status: "published",
    });
    for (const [sku, label, stock] of [
      ["NB-100", "100 pages", 20],
      ["NB-200", "200 pages", 5],
      ["NB-400", "400 pages", 0],
    ] as const) {
      const variant = await ProductVariant.create({
        productId: product._id,
        sku,
        label,
        unit: "piece",
        packQuantity: 1,
        pricePaise: 3000,
        mrpPaise: 3500,
      });
      await InventoryItem.create({ variantId: variant._id, onHand: stock });
    }
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("downloads every pack with what's on the shelf and empty columns to fill", async () => {
    const rows = parseCsv(await stockSheet(admin));
    expect(rows[0]).toEqual(["sku", "product", "pack", "on_shelf", "count", "change", "reason", "alert_below"]);
    expect(rows.slice(1)).toEqual([
      ["NB-100", "Notebook", "100 pages", "20", "", "", "", ""],
      ["NB-200", "Notebook", "200 pages", "5", "", "", "", ""],
      ["NB-400", "Notebook", "400 pages", "0", "", "", "", ""],
    ]);
    // only an owner's sheet has purchase prices
    expect(parseCsv(await stockSheet(owner))[0]).toEqual(expect.arrayContaining(["purchase_price", "tally_name", "hsn", "gst"]));
  });

  it("fills in Tally names, HSN codes and GST rates from an owner's sheet", async () => {
    const taxed = (...rows: string[]) => ["sku,tally_name,hsn,gst", ...rows].join("\n");
    expect((await planStockImport(admin, taxed("NB-100,Notebook 100,,"))).rows[0]).toMatchObject({ outcome: "error", message: expect.stringContaining("Only an owner") });
    const text = taxed("NB-100,Notebook 100,902,18%", "NB-200,Notebook 200,,", "NB-400,,,");
    const plan = await planStockImport(owner, text);
    // Excel drops the 0 in front of an HSN code like 0902
    expect(plan.rows.map((row) => [row.outcome, row.message])).toEqual([
      ["apply", "Sets Tally name “Notebook 100”, HSN 0902 and GST 18%."],
      ["apply", "Sets Tally name “Notebook 200”."],
      ["same", "Nothing filled in."],
    ]);
    expect(await applyStockImport(owner, text)).toMatchObject({ applied: 2, failed: [] });
    expect((await ProductVariant.findOne({ sku: "NB-200" })).tallyName).toBe("Notebook 200");
    expect(await Product.findOne({ slug: "notebook" })).toMatchObject({ hsnCode: "0902", gstRatePercent: 18 });
    expect(await AuditLog.countDocuments({ action: "product.tax" })).toBe(1);
    // downloaded and sent back as it is, nothing changes
    expect((await planStockImport(owner, await stockSheet(owner))).rows.every((row) => row.outcome === "same")).toBe(true);
    // one pack's row can change the product's rate, but two can't ask for different ones
    const clash = await planStockImport(owner, taxed("NB-100,,,5", "NB-200,,,18", "NB-400,,,0"));
    expect(clash.rows.map((row) => row.outcome)).toEqual(["apply", "same", "error"]);
    const wrong = await planStockImport(owner, taxed("NB-100,,48,", "NB-200,,,12", "NB-400,,,abc"));
    expect(wrong.rows.map((row) => row.message)).toEqual(["HSN code is 4, 6 or 8 digits.", "GST must be one of 0, 5, 18, 40.", "GST must be one of 0, 5, 18, 40."]);
  });

  it("sets alert levels for staff and purchase prices for owners only", async () => {
    const withMore = (...rows: string[]) => ["sku,count,change,reason,alert_below,purchase_price", ...rows].join("\n");
    const staffPlan = await planStockImport(admin, withMore("NB-100,,,,15,", "NB-200,,,,,6.50"));
    expect(staffPlan.rows.map((row) => row.outcome)).toEqual(["apply", "error"]);
    expect(staffPlan.rows[1].message).toContain("Only an owner");
    await applyStockImport(owner, withMore("NB-100,25,,Counted,15,6.50", "NB-200,,,,,₹12"));
    expect(await onHand("NB-100")).toBe(25);
    const one = await ProductVariant.findOne({ sku: "NB-100" }).select("+costPaise");
    expect(one.costPaise).toBe(650);
    expect((await InventoryItem.findOne({ variantId: one._id })).alertBelow).toBe(15);
    expect((await ProductVariant.findOne({ sku: "NB-200" }).select("+costPaise")).costPaise).toBe(1200);
    // the owner's own sheet, uploaded back unchanged, changes nothing
    const again = await planStockImport(owner, await stockSheet(owner));
    expect(again.rows.every((row) => row.outcome === "same")).toBe(true);
  });

  it("says what each row will do without changing anything", async () => {
    const { rows, problem } = await planStockImport(
      admin,
      sheet(
        "NB-100,12,,Monthly count", // counted 12 of 20: take off 8, which staff need an owner for
        "nb-200,,+3,", // a change, and SKUs in any case; the shared reason covers it
        "NB-400,,,", // nothing filled in
        "NB-999,4,,Counted", // no such pack
        "NB-100,,1,Counted again", // already on an earlier row
      ),
      "Shelf check",
    );
    expect(problem).toBeUndefined();
    expect(rows.map((row) => [row.line, row.outcome, row.delta, row.after])).toEqual([
      [2, "approval", -8, 12],
      [3, "apply", 3, 8],
      [4, "same", undefined, undefined],
      [5, "error", undefined, undefined],
      [6, "error", undefined, undefined],
    ]);
    expect(rows[1].reason).toBe("Shelf check");
    expect(rows[3].message).toBe("No pack has this SKU.");
    expect(await onHand("NB-100")).toBe(20);
    expect(await InventoryMovement.countDocuments()).toBe(0);
  });

  it("refuses rows that can't be right", async () => {
    const { rows } = await planStockImport(
      admin,
      sheet("NB-100,5,2,Both filled", "NB-200,,-9,Too many", "NB-400,2.5,,Half"),
    );
    expect(rows.map((row) => row.message)).toEqual([
      "Fill Count or Change, not both.",
      "Only 5 on the shelf; it can’t go below 0.",
      "Count must be a whole number, 0 or more.",
    ]);
    const words = await planStockImport(admin, sheet("NB-100,,x,What", ",4,,No code"));
    expect(words.rows.map((row) => row.message)).toEqual(["Change must be a whole number, like 12 or -3.", "No SKU."]);
    const noReason = await planStockImport(admin, sheet("NB-100,,4,"));
    expect(noReason.rows[0]).toMatchObject({ outcome: "error", message: expect.stringContaining("Add a reason") });
  });

  it("explains a sheet it can't read at all", async () => {
    expect((await planStockImport(admin, "product,price\nNotebook,30")).problem).toMatch(/“sku” column/);
    expect((await planStockImport(admin, "sku,product\nNB-100,Notebook")).problem).toMatch(/“count” or a “change”/);
    expect((await planStockImport(admin, "sku,count")).problem).toMatch(/no rows/);
    const huge = ["sku,change", ...Array.from({ length: 2001 }, (_, i) => `X-${i},1`)].join("\n");
    expect((await planStockImport(admin, huge)).problem).toMatch(/up to 2000 packs/);
  });

  it("applies the sheet through the normal stock change, so big changes wait for an owner", async () => {
    await SystemSetting.create({ key: "large-stock-threshold", value: 50 });
    const text = sheet("NB-100,25,,Monthly count", "NB-200,,60,Supplier delivery", "NB-400,,-1,Damaged", "NB-999,1,,Counted");
    expect((await planStockImport(admin, text)).rows.map((row) => row.outcome)).toEqual(["apply", "approval", "error", "error"]);
    const result = await applyStockImport(admin, text);
    expect(result).toEqual({
      applied: 1,
      waiting: 1,
      failed: [
        { line: 4, sku: "NB-400", message: "Only 0 on the shelf; it can’t go below 0." },
        { line: 5, sku: "NB-999", message: "No pack has this SKU." },
      ],
    });
    expect(await onHand("NB-100")).toBe(25);
    // the 60 waits for the owner, as it would from the Stock page
    expect(await onHand("NB-200")).toBe(5);
    expect(await ApprovalRequest.countDocuments({ kind: "stock", state: "pending" })).toBe(1);
    expect(await AuditLog.countDocuments({ actorId: admin })).toBeGreaterThan(0);
    // reading the same counts again changes nothing more
    expect((await planStockImport(admin, text)).rows[0]).toMatchObject({ outcome: "same", after: 25 });
  });

  it("lets an owner's big changes through at once", async () => {
    await applyStockImport(owner, sheet("NB-200,,150,Supplier delivery"));
    expect(await onHand("NB-200")).toBe(155);
  });

  it("is for staff who can change stock only", async () => {
    await expect(stockSheet(rider)).rejects.toThrow("FORBIDDEN");
    await expect(planStockImport(rider, sheet("NB-100,1,,Counted"))).rejects.toThrow("FORBIDDEN");
    await expect(applyStockImport(rider, sheet("NB-100,1,,Counted"))).rejects.toThrow("FORBIDDEN");
    expect(await onHand("NB-100")).toBe(20);
  });
});
