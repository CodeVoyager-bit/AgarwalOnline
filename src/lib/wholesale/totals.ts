import { formatPrice } from "../display";
import type { PayWay } from "./words";

/**
 * What a wholesale bill comes to. The counter shows these figures while staff type and the server works them out
 * again from the lines when it saves, with the same functions. All in paise; rates include GST.
 */
export type SumLine = { quantity: number; ratePaise: number };
export const lineAmount = (line: SumLine) => line.quantity * line.ratePaise;

/** Items, less what was taken off the whole bill, rounded to the rupee as shops do (50 paise goes up). */
export function billSum(lines: SumLine[], lessPaise = 0) {
  const subtotalPaise = lines.reduce((sum, line) => sum + lineAmount(line), 0);
  const exact = subtotalPaise - lessPaise;
  const totalPaise = Math.round(exact / 100) * 100;
  return { subtotalPaise, lessPaise, roundPaise: totalPaise - exact, totalPaise };
}

export type Paid = { method: PayWay; amountPaise: number };
export const paidSum = (paid: Paid[]) => paid.reduce((sum, part) => sum + part.amountPaise, 0);

/**
 * Whether staff may give this bill at these rates. Each line has its floor (rates.ts, staffFloor), and the whole
 * bill has the sum of them, so "Less ₹" can't be used to go under what the lines allow.
 */
export function limitProblem(lines: (SumLine & { name: string; floorPaise: number | null })[], lessPaise = 0) {
  const low = lines.find((line) => line.floorPaise != null && line.ratePaise < line.floorPaise);
  if (low) return `${low.name}: the lowest you can give is ${formatPrice(low.floorPaise!)}. The owner can save a lower rate for this shop.`;
  if (!lessPaise) return null;
  const least = lines.reduce((sum, line) => sum + line.quantity * (line.floorPaise ?? line.ratePaise), 0);
  const { subtotalPaise } = billSum(lines);
  const most = Math.max(0, subtotalPaise - least);
  return lessPaise > most ? (most ? `The most you can take off this bill is ${formatPrice(most)}.` : "These rates are already the lowest you can give, so nothing more can come off.") : null;
}
