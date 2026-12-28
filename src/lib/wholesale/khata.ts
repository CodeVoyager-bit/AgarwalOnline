import { formatPrice } from "../display";

/**
 * The khata: what a shop owes. Every bill, payment, return and correction is one entry and nothing is ever
 * rewritten; what is owed, what is late and what a payment cleared are worked out from the entries here.
 * Money paid with a bill, and goods returned from it, clear that bill first. Everything else clears the oldest.
 */
export const KHATA_KINDS = ["opening", "bill", "payment", "return", "cancel", "less", "more"] as const;
export type KhataKind = (typeof KHATA_KINDS)[number];
export const KHATA_WORDS: Record<KhataKind, string> = {
  opening: "Old balance",
  bill: "Bill",
  payment: "Payment",
  return: "Goods returned",
  cancel: "Cancelled",
  less: "Taken off",
  more: "Added",
};
export type KhataEntryLike = {
  id: string;
  kind: KhataKind;
  /** Added to what the shop owes: above zero for a bill, below for a payment. */
  amountPaise: number;
  at: Date;
  /** When it has to be paid by. */
  dueAt?: Date | null;
  /** The bill or return this entry is about. */
  billId?: string | null;
  /** The bill it clears first. */
  clearsId?: string | null;
};
export type OwedEntry = KhataEntryLike & { leftPaise: number; late: boolean };

export function khataState(entries: KhataEntryLike[], now = new Date()) {
  const owed = entries.filter((entry) => entry.amountPaise > 0).sort((a, b) => +a.at - +b.at);
  const left = new Map(owed.map((entry) => [entry.id, entry.amountPaise]));
  const bills = new Map(owed.flatMap((entry) => (entry.kind === "bill" && entry.billId ? [[entry.billId, entry.id] as const] : [])));
  let money = 0;
  const clear = (id: string, paise: number) => {
    const take = Math.min(left.get(id)!, paise);
    left.set(id, left.get(id)! - take);
    return paise - take;
  };
  for (const entry of entries) {
    if (entry.amountPaise >= 0) continue;
    const own = entry.clearsId ? bills.get(entry.clearsId) : undefined;
    money += own ? clear(own, -entry.amountPaise) : -entry.amountPaise;
  }
  for (const entry of owed) money = clear(entry.id, money);
  const open: OwedEntry[] = owed
    .map((entry) => ({ ...entry, leftPaise: left.get(entry.id)!, late: Boolean(entry.dueAt && entry.dueAt < now) }))
    .filter((entry) => entry.leftPaise > 0);
  return {
    open,
    /** What is owed now; below zero is the shop's money kept in advance. */
    owedPaise: open.reduce((sum, entry) => sum + entry.leftPaise, 0) - money,
    latePaise: open.filter((entry) => entry.late).reduce((sum, entry) => sum + entry.leftPaise, 0),
    /** The earliest date money is due by, already past when late. */
    nextDue: open.flatMap((entry) => (entry.dueAt ? [entry.dueAt] : [])).sort((a, b) => +a - +b)[0] ?? null,
  };
}
export type KhataState = ReturnType<typeof khataState>;

/** What the owner lets one shop owe. A limit of zero means it pays for every bill at once. */
export type CreditTerms = { creditLimitPaise: number; creditDays: number; allowNext?: boolean };

/** Why this much can't go on udhaar, or null. `allowNext` is the owner's one-time yes. */
export function udhaarProblem(terms: CreditTerms, state: Pick<KhataState, "owedPaise" | "latePaise">, morePaise: number) {
  if (morePaise <= 0 || terms.allowNext) return null;
  if (terms.creditLimitPaise <= 0) return "This shop has no udhaar. The owner can give it a limit on the shop’s page.";
  if (state.latePaise > 0) return `${formatPrice(state.latePaise)} is late. Take that first, or ask the owner to allow the next bill.`;
  const roomPaise = Math.max(0, terms.creditLimitPaise - state.owedPaise);
  return morePaise > roomPaise ? `Over the udhaar limit: ${formatPrice(roomPaise)} is left. Take the rest now, or ask the owner to allow the next bill.` : null;
}

/** The end of the day `days` from now in India, so nobody is late on the last day itself. */
export function dueDate(from: Date, days: number) {
  const day = new Date(from.getTime() + (330 + days * 1440) * 60_000).toISOString().slice(0, 10);
  return new Date(`${day}T23:59:59.999+05:30`);
}
