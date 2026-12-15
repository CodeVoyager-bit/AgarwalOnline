import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { auditDetailIds, auditRows, fieldLabel } from "../src/lib/audit-details";
import { formatPrice } from "../src/lib/display";

const PACK = new mongoose.Types.ObjectId();
const names = (id: string) => (id === String(PACK) ? "Wax Crayons · Pack of 12 colours" : undefined);

describe("audit trail details in the shop's words", () => {
  it("lists only what changed in a pack, and counts what stayed the same", () => {
    const { rows, unchanged } = auditRows(
      {
        before: { label: "Pack of 12 colours", maxQuantity: 10, active: true },
        after: { label: "Pack of 12 colours", maxQuantity: 100, active: true },
      },
      names,
    );
    expect(rows).toEqual([{ label: "Most in one order", before: "10", after: "100" }]);
    expect(unchanged).toBe(2);
  });

  it("says money in rupees, names the record an id points at, and leaves out bookkeeping fields", () => {
    const { rows } = auditRows(
      {
        variantId: PACK,
        before: { _id: PACK, pricePaise: 4500, updatedAt: new Date("2026-12-01") },
        after: { _id: PACK, pricePaise: 5000, updatedAt: new Date("2026-12-14") },
      },
      names,
    );
    expect(rows).toEqual([
      { label: "Pack", value: "Wax Crayons · Pack of 12 colours" },
      { label: "Price", before: formatPrice(4500), after: formatPrice(5000) },
    ]);
  });

  it("says what was added to or removed from a list", () => {
    const { rows } = auditRows({ pin: "402106", area: "Nagothane", before: ["402107"], after: ["402107", "402106"] }, names);
    expect(rows).toEqual([
      { label: "PIN code", value: "402106" },
      { label: "Area", value: "Nagothane" },
      { label: "Added", value: "402106" },
    ]);
  });

  it("shows a new record's fields with no 'before', and an English name for one kept in two languages", () => {
    const { rows } = auditRows({ after: { name: { en: "Crayons", mr: "क्रेयॉन्स" }, active: false } }, names);
    expect(rows).toEqual([
      { label: "Name", after: "Crayons" },
      { label: "Switched on", after: "No" },
    ]);
  });

  it("never shows a code, password or token, and lists an order's lines by name", () => {
    const { rows } = auditRows(
      { code: "123456", passwordHash: "x", session: { token: { value: "abc" } }, items: [{ name: "Gel Pen", quantity: 2 }, { name: "A4 Notebook", quantity: 1 }] },
      names,
    );
    expect(rows).toEqual([
      { label: "Code", value: "hidden" },
      { label: "Password hash", value: "hidden" },
      { label: "Session · Token", value: "hidden" },
      { label: "Items", value: "Gel Pen × 2, A4 Notebook × 1" },
    ]);
  });

  it("reads a bare before and after as the field the action changed", () => {
    expect(auditRows({ before: 3100, after: 3400 }, names, "variant.cost").rows).toEqual([
      { label: "Cost price", before: formatPrice(3100), after: formatPrice(3400) },
    ]);
    expect(auditRows({ before: ["a.jpg"], after: ["a.jpg", "b.jpg"] }, names, "product.photos.update").rows).toEqual([
      { label: "Photos", before: "1 photo", after: "2 photos" },
    ]);
  });

  it("finds the ids inside details, and names fields it has no word for", () => {
    expect(auditDetailIds({ riderId: PACK, nested: { list: [String(PACK)] } })).toEqual([String(PACK), String(PACK)]);
    expect(fieldLabel("schoolId")).toBe("School");
    expect(fieldLabel("discountPaise")).toBe("Discount");
    expect(fieldLabel("returnRequested")).toBe("Return requested");
  });
});
