import { z } from "zod";
export const rulesSchema = z.object({
  cutoffHour: z.number().int().min(0).max(23),
  freeThresholdPaise: z.number().int().min(0),
  blackoutDates: z.array(z.iso.date()),
  holidays: z.array(z.number().int().min(0).max(6)),
});
export type DeliveryRules = z.infer<typeof rulesSchema>;
export const defaultRules: DeliveryRules = {
  cutoffHour: 15,
  freeThresholdPaise: 50000,
  blackoutDates: [],
  holidays: [],
};
/** The delivery window saved on an order: there are no time slots, the rider comes as soon as possible. */
export const ASAP_WINDOW = "As soon as possible";
export function istDate(now: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function earliestDelivery(now: Date, rules: DeliveryRules) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const date = new Date(`${istDate(now)}T00:00:00Z`);
  if (Number(parts) >= rules.cutoffHour) date.setUTCDate(date.getUTCDate() + 1);
  for (let i = 0; i < 60; i++) {
    const day = date.toISOString().slice(0, 10);
    if (
      !rules.blackoutDates.includes(day) &&
      !rules.holidays.includes(date.getUTCDay())
    )
      return day;
    date.setUTCDate(date.getUTCDate() + 1);
  }
  throw Error("No delivery dates are available.");
}
/**
 * When an order placed now arrives, in words, skipping closed days as checkout does: "today",
 * "tomorrow" or "on Monday". `later` is the same for an order placed just after today's cutoff, so a
 * countdown on the page can turn over without a reload.
 */
export function deliveryPromise(now: Date, rules: DeliveryRules) {
  const today = istDate(now);
  const tomorrow = istDate(new Date(now.getTime() + 86_400_000));
  const say = (day: string) =>
    day === today
      ? "today"
      : day === tomorrow
        ? "tomorrow"
        : `on ${new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}`;
  const next = earliestDelivery(now, rules);
  const afterCutoff = earliestDelivery(new Date(`${today}T${String(rules.cutoffHour).padStart(2, "0")}:00:00+05:30`), rules);
  return { today: next === today, now: say(next), later: say(afterCutoff) };
}
export function deliveryFee(
  subtotal: number,
  areaFee: number,
  rules: DeliveryRules,
) {
  if (
    !Number.isSafeInteger(subtotal) ||
    subtotal < 0 ||
    !Number.isSafeInteger(areaFee) ||
    areaFee < 0
  )
    throw Error("Invalid money");
  return subtotal >= rules.freeThresholdPaise ? 0 : areaFee;
}
