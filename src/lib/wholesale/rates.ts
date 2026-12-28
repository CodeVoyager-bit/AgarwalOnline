import { z } from "zod";
import { formatPrice } from "../display";

/**
 * Wholesale rates, the way the trade quotes them: "sold by the dozen; 12 at ₹85, 48 at ₹82, 144 at ₹78".
 * Plain functions, so the counter, the shop's phone, the Excel sheet and the server all agree. A rate is for
 * one of the item's unit (one piece, one dozen, one box) and includes GST, like every price here.
 */
export type Slab = { minQuantity: number; pricePaise: number };
export type WholesaleRate = {
  /** Sold in sets of this many: 1 for loose, 12 for the dozen, 144 for a carton. */
  step: number;
  /** From the smallest quantity up; the first one's quantity is the least a shop can order. */
  slabs: Slab[];
};
export const MAX_SLABS = 4;
export const MAX_QUANTITY = 10000;

const whole = (label: string, max: number) =>
  z
    .number({ error: `${label}: enter a whole number.` })
    .int(`${label}: enter a whole number.`)
    .min(1, `${label}: at least 1.`)
    .max(max, `${label}: at most ${max}.`);

/** What a rate must look like whichever way it was typed: the product's page or the stock sheet. */
export const rateSchema = z
  .object({
    step: whole("Sold in sets of", 1000),
    slabs: z
      .array(
        z.object({
          minQuantity: whole("Quantity", MAX_QUANTITY),
          pricePaise: z.number({ error: "Rate: enter an amount in rupees." }).int().min(1, "Rate: enter an amount in rupees.").max(100_000_000),
        }),
      )
      .min(1, "Enter at least one quantity and its rate.")
      .max(MAX_SLABS, `At most ${MAX_SLABS} rates per pack.`),
  })
  .superRefine(({ step, slabs }, ctx) => {
    const say = (message: string) => ctx.addIssue({ code: "custom", message });
    slabs.forEach((slab, index) => {
      if (slab.minQuantity % step) say(`${slab.minQuantity} isn’t a whole number of sets of ${step}.`);
      const before = slabs[index - 1];
      if (!before) return;
      if (slab.minQuantity <= before.minQuantity) say("Put the quantities in order, smallest first.");
      else if (slab.pricePaise >= before.pricePaise) say(`The rate from ${slab.minQuantity} must be lower than the rate from ${before.minQuantity}.`);
    });
  });

/** Why these rates can't be used for this item, or null: nothing may be sold above its MRP. */
export function rateProblem(rate: WholesaleRate, mrpPaise?: number | null) {
  const highest = rate.slabs[0]?.pricePaise;
  return mrpPaise && highest && highest > mrpPaise ? `The rate ${formatPrice(highest)} is above the MRP ${formatPrice(mrpPaise)}.` : null;
}

/** "12@85, 48@82, 144@78.50" from the stock sheet, as slabs; throws a plain message when it can't be read. (12:45 works too, but Excel turns that into a time.) */
export function parseSlabs(text: string): Slab[] {
  return text
    .split(/[,;|]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^(\d{1,5})\s*[:=@]\s*₹?\s*(\d{1,7}(?:\.\d{1,2})?)$/.exec(part);
      if (!match) throw Error(`Wholesale rates look like 12@85, 48@82 (quantity@rate). “${part.slice(0, 30)}” can’t be read.`);
      return { minQuantity: Number(match[1]), pricePaise: Math.round(Number(match[2]) * 100) };
    });
}
export const slabsText = (slabs: Slab[]) => slabs.map((slab) => `${slab.minQuantity}@${slab.pricePaise / 100}`).join(", ");

/** "12@85, 48@82, in 12s": a rate in one line, for the owner's product page and the audit trail. */
export const rateWords = (rate: WholesaleRate) => `${slabsText([...rate.slabs])}${rate.step > 1 ? `, in ${rate.step}s` : ""}`;

/** The least a shop can order of a pack. */
export const minimumOf = (rate: WholesaleRate) => rate.slabs[0].minQuantity;

/** The rate at a quantity: the last slab it reaches. */
export function slabFor(rate: WholesaleRate, quantity: number): Slab {
  return rate.slabs.findLast((slab) => quantity >= slab.minQuantity) ?? rate.slabs[0];
}

/** "Add 12 more for ₹82 each": the next slab up and how many more reach it, or null at the best rate. */
export function nextSlab(rate: WholesaleRate, quantity: number) {
  const next = rate.slabs.find((slab) => slab.minQuantity > quantity);
  return next ? { more: next.minQuantity - quantity, pricePaise: next.pricePaise } : null;
}

/** What the shop earns selling one pack at MRP, in paise and as a share of the MRP: how the trade says margin. */
export function marginOnMrp(pricePaise: number, mrpPaise: number) {
  const paise = mrpPaise - pricePaise;
  return paise > 0 && mrpPaise > 0 ? { paise, percent: Math.round((paise / mrpPaise) * 1000) / 10 } : null;
}

/** The part of a GST-inclusive rate before tax, which a shop with a GSTIN compares: it claims the tax back. */
export const beforeGst = (pricePaise: number, percent: number) => Math.round((pricePaise * 100) / (100 + percent));

/** The whole number of sets at or under a quantity. */
export const lower = (rate: Pick<WholesaleRate, "step">, quantity: number) => Math.floor(quantity / rate.step) * rate.step;

/** Why a shop can't order this many, or null. Never says how much there is: staff answer that. */
export function quantityProblem(rate: WholesaleRate, quantity: number) {
  const least = rate.slabs.length ? minimumOf(rate) : rate.step;
  if (!Number.isSafeInteger(quantity) || quantity < 1) return "Enter a whole number.";
  if (quantity < least) return `The least you can order is ${least}.`;
  if (quantity % rate.step) return `Sold in sets of ${rate.step}: ${lower(rate, quantity)} or ${lower(rate, quantity) + rate.step}.`;
  if (quantity > MAX_QUANTITY) return `At most ${MAX_QUANTITY} on one order. Call us for more.`;
  return null;
}

/** "Sets of 12 · least 24", "Any quantity" */
export function packingWords(rate: WholesaleRate) {
  const least = rate.slabs.length ? minimumOf(rate) : rate.step;
  if (rate.step === 1) return least === 1 ? "Any quantity" : `Least ${least}`;
  return least === rate.step ? `In sets of ${rate.step}` : `In sets of ${rate.step} · least ${least}`;
}

/** What makes one shop's rate its own: a rate saved for the item, or a percent off everything. */
export type ShopTerms = { ownPaise?: number | null; discountPercent?: number | null };

/**
 * The rate a shop gets, before anyone types another: its own saved rate, else the normal rate for that
 * quantity less the shop's discount. The two are never added together. Null when the item has no rate yet.
 */
export function rateFor(rate: WholesaleRate, quantity: number, terms: ShopTerms = {}) {
  const normalPaise = rate.slabs.length ? slabFor(rate, quantity).pricePaise : null;
  if (terms.ownPaise) return { ratePaise: terms.ownPaise, normalPaise, from: "own" as const };
  if (normalPaise == null) return { ratePaise: null, normalPaise: null, from: "none" as const };
  const percent = terms.discountPercent ?? 0;
  return percent > 0
    ? { ratePaise: Math.max(1, Math.round((normalPaise * (100 - percent)) / 100)), normalPaise, from: "discount" as const }
    : { ratePaise: normalPaise, normalPaise, from: "normal" as const };
}

/**
 * The least staff may take for one, or null when there is nothing to compare with (an item without a rate).
 * It is the item's own lowest rate if the owner set one, else the limit under the normal rate; and a rate the
 * owner saved for this shop is always allowed, however low.
 */
export function staffFloor(usual: ReturnType<typeof rateFor>, limitPercent: number, lowestPaise?: number | null) {
  const floor = lowestPaise ?? (usual.normalPaise == null ? null : Math.ceil((usual.normalPaise * (100 - limitPercent)) / 100));
  return floor == null ? usual.ratePaise : Math.min(floor, usual.ratePaise ?? floor);
}

/** An item's rates as one shop sees them: its own rate alone, or the normal ones less its discount. */
export const shopSlabs = (item: WholesaleRate, terms: ShopTerms = {}): Slab[] =>
  terms.ownPaise
    ? [{ minQuantity: item.slabs[0]?.minQuantity ?? item.step, pricePaise: terms.ownPaise }]
    : item.slabs.map(({ minQuantity }) => ({ minQuantity, pricePaise: rateFor(item, minQuantity, terms).ratePaise! }));
