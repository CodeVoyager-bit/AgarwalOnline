import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseSlabs, quantityProblem, rateFor, rateProblem, staffFloor, type WholesaleRate } from "../src/lib/wholesale/rates";
import { billSum, limitProblem } from "../src/lib/wholesale/totals";
import { dueDate, khataState, udhaarProblem, type KhataEntryLike } from "../src/lib/wholesale/khata";
import { countWords } from "../src/lib/wholesale/words";

const pens: WholesaleRate = { step: 12, slabs: [{ minQuantity: 12, pricePaise: 8500 }, { minQuantity: 48, pricePaise: 8200 }, { minQuantity: 144, pricePaise: 7850 }] };

describe("which rate a shop gets", () => {
  it("is the normal rate for the quantity", () => {
    expect(rateFor(pens, 12).ratePaise).toBe(8500);
    expect(rateFor(pens, 47).ratePaise).toBe(8500);
    expect(rateFor(pens, 48).ratePaise).toBe(8200);
    expect(rateFor(pens, 500).ratePaise).toBe(7850);
  });
  it("is the first slab when staff bill fewer than the least a shop can order", () => expect(rateFor(pens, 5).ratePaise).toBe(8500));
  it("takes the shop's discount off", () => expect(rateFor(pens, 48, { discountPercent: 3 })).toMatchObject({ ratePaise: 7954, normalPaise: 8200, from: "discount" }));
  it("uses a saved rate as it is, never with the discount on top", () =>
    expect(rateFor(pens, 48, { ownPaise: 8000, discountPercent: 3 })).toMatchObject({ ratePaise: 8000, from: "own" }));
  it("is empty for an item without a rate", () => expect(rateFor({ step: 1, slabs: [] }, 5, { discountPercent: 3 }).ratePaise).toBeNull());
  it("never sells above MRP", () => {
    expect(rateProblem(pens, 8000)).toContain("above the MRP");
    expect(rateProblem(pens, 10000)).toBeNull();
    expect(rateProblem(pens, null)).toBeNull();
  });
  it("reads the Excel sheet's rates", () => expect(parseSlabs("12@85, 48@82, 144@78.50")).toEqual(pens.slabs));
  it("holds shops to whole sets", () => {
    expect(quantityProblem(pens, 24)).toBeNull();
    expect(quantityProblem(pens, 30)).toContain("24 or 36");
    expect(quantityProblem(pens, 6)).toContain("least you can order is 12");
  });
});

describe("how low staff can go", () => {
  it("is the limit under the normal rate", () => expect(staffFloor(rateFor(pens, 48), 10)).toBe(7380));
  it("is the item's own lowest rate when the owner set one", () => expect(staffFloor(rateFor(pens, 48), 10, 8000)).toBe(8000));
  it("is never above a rate the owner saved for the shop", () => expect(staffFloor(rateFor(pens, 48, { ownPaise: 7000 }), 10)).toBe(7000));
  it("has nothing to compare with when the item has no rate", () => expect(staffFloor(rateFor({ step: 1, slabs: [] }, 1), 10)).toBeNull());
  const line = { name: "Pens", quantity: 48, floorPaise: 7380 };
  it("stops ₹8 typed for ₹80", () => expect(limitProblem([{ ...line, ratePaise: 800 }])).toContain("lowest you can give is ₹73.80"));
  it("covers what is taken off the whole bill", () => {
    expect(limitProblem([{ ...line, ratePaise: 8200 }], 48 * 820)).toBeNull();
    expect(limitProblem([{ ...line, ratePaise: 8200 }], 48 * 820 + 1)).toContain("most you can take off");
    expect(limitProblem([{ ...line, ratePaise: 7380 }], 100)).toContain("already the lowest");
  });
});

describe("what a bill comes to", () => {
  it("adds up, takes the discount off and rounds to the rupee", () => {
    expect(billSum([{ quantity: 3, ratePaise: 3333 }], 0)).toEqual({ subtotalPaise: 9999, lessPaise: 0, roundPaise: 1, totalPaise: 10000 });
    expect(billSum([{ quantity: 12, ratePaise: 7850 }, { quantity: 1, ratePaise: 1030 }], 500)).toEqual({ subtotalPaise: 95230, lessPaise: 500, roundPaise: -30, totalPaise: 94700 });
  });
  it("says quantities with their unit", () => {
    expect(countWords(1, "box")).toBe("1 box");
    expect(countWords(3, "box")).toBe("3 boxes");
    expect(countWords(2, "dozen")).toBe("2 dozen");
  });
});

describe("the khata", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, n));
  const bill = (id: string, at: number, amountPaise: number, due = 40): KhataEntryLike => ({ id: `e${id}`, kind: "bill", billId: id, amountPaise, at: day(at), dueAt: day(due) });
  it("clears the oldest bill with money paid later", () => {
    const state = khataState([bill("A", 1, 500, 5), bill("B", 2, 700), { id: "p", kind: "payment", amountPaise: -600, at: day(3) }], day(10));
    expect(state.owedPaise).toBe(600);
    expect(state.open.map((entry) => [entry.billId, entry.leftPaise])).toEqual([["B", 600]]);
    expect(state.latePaise).toBe(0);
  });
  it("clears a bill with the money paid on it, and leaves the old one late", () => {
    const state = khataState([bill("A", 1, 500, 5), bill("B", 8, 700), { id: "p", kind: "payment", amountPaise: -700, at: day(8), billId: "B", clearsId: "B" }], day(10));
    expect(state.open.map((entry) => entry.billId)).toEqual(["A"]);
    expect(state.latePaise).toBe(500);
  });
  it("takes a cancelled bill off without touching the others", () => {
    const entries = [bill("A", 1, 500), bill("B", 2, 1000), { id: "p", kind: "payment", amountPaise: -400, at: day(2), billId: "B", clearsId: "B" }] as KhataEntryLike[];
    entries.push({ id: "c", kind: "cancel", amountPaise: -600, at: day(3), billId: "B", clearsId: "B" });
    expect(khataState(entries).open.map((entry) => [entry.billId, entry.leftPaise])).toEqual([["A", 500]]);
  });
  it("keeps money paid in advance for the shop", () => expect(khataState([{ id: "p", kind: "payment", amountPaise: -300, at: day(1) }]).owedPaise).toBe(-300));
  it("uses a return's extra for the oldest bill", () => {
    const state = khataState([bill("A", 1, 500), bill("B", 2, 100), { id: "r", kind: "return", amountPaise: -300, at: day(3), billId: "R", clearsId: "B" }]);
    expect(state.open.map((entry) => [entry.billId, entry.leftPaise])).toEqual([["A", 300]]);
  });
  it("gives udhaar only within the limit, and not while a bill is late", () => {
    const terms = { creditLimitPaise: 1000, creditDays: 15 };
    expect(udhaarProblem({ creditLimitPaise: 0, creditDays: 0 }, { owedPaise: 0, latePaise: 0 }, 1)).toContain("no udhaar");
    expect(udhaarProblem(terms, { owedPaise: 400, latePaise: 0 }, 600)).toBeNull();
    expect(udhaarProblem(terms, { owedPaise: 400, latePaise: 0 }, 601)).toContain("Over the udhaar limit");
    expect(udhaarProblem(terms, { owedPaise: 400, latePaise: 100 }, 1)).toContain("late");
    expect(udhaarProblem({ ...terms, allowNext: true }, { owedPaise: 4000, latePaise: 100 }, 600)).toBeNull();
    expect(udhaarProblem(terms, { owedPaise: 4000, latePaise: 100 }, 0)).toBeNull();
  });
  it("is due at the end of the last day in India", () => expect(dueDate(new Date("2026-12-28T20:00:00Z"), 15).toISOString()).toBe("2027-01-13T18:29:59.999Z"));
});

describe("one door", () => {
  // Agarwal Online's pages can't show a wholesale record by mistake if nothing outside this folder can open one
  it("only src/lib/wholesale opens wholesale records", () => {
    const root = join(__dirname, "..", "src");
    const files = (folder: string): string[] =>
      readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    const inside = join(root, "lib", "wholesale");
    const allowed = [join(root, "lib", "db", "indexes.ts")]; // builds every collection's indexes at start-up
    const wrong = files(root)
      .filter((path) => !path.startsWith(inside) && !allowed.includes(path))
      .filter((path) => /wholesale\/models|["'`](Wholesale(Item|Shop|ShopRate|Invite|Order|Bill|Khata)|wholesale(items|shops|shoprates|invites|orders|bills|khatas))["'`]/.test(readFileSync(path, "utf8")))
      .map((path) => relative(root, path));
    expect(wrong).toEqual([]);
  });
});
