import { describe, expect, it } from "vitest";
import { repeatLines } from "../src/lib/catalog/order-again";

const product = (slug: string, variants: { id: string; available: number; maxQuantity: number }[]) => ({ slug, variants }) as never;

describe("Order again: a past order as it can be bought today", () => {
  const shelf = [
    product("pen", [{ id: "pen-1", available: 50, maxQuantity: 10 }]),
    product("ruler", [{ id: "ruler-1", available: 3, maxQuantity: 10 }]),
    product("glue", [{ id: "glue-1", available: 0, maxQuantity: 10 }]),
  ];

  it("keeps each line at what was ordered, held to the shelf and the per-order limit", () => {
    const { lines, missing } = repeatLines(
      [
        { variantId: "pen-1", quantity: 12 },
        { variantId: "ruler-1", quantity: 5 },
      ],
      shelf,
    );
    expect(lines.map((line) => [line.variant.id, line.quantity])).toEqual([
      ["pen-1", 10],
      ["ruler-1", 3],
    ]);
    expect(missing).toBe(0);
  });

  it("counts a sold-out or no longer sold line instead of listing it, and asks for what was ordered, not what was packed", () => {
    const { lines, missing } = repeatLines(
      [
        { variantId: "glue-1", quantity: 1 },
        { variantId: "gone-1", quantity: 2 },
        { variantId: "pen-1", quantity: 1, orderedQuantity: 4 },
      ],
      shelf,
    );
    expect(lines.map((line) => [line.variant.id, line.quantity])).toEqual([["pen-1", 4]]);
    expect(missing).toBe(2);
  });
});
