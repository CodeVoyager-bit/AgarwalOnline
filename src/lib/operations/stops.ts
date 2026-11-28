/** Within one day: the parcel already on its way, then a missed one to try again, then the rest. */
const NEXT_UP: Record<string, number> = { "out-for-delivery": 0, attempted: 1, assigned: 2 };

type Stop = { deliveryDate?: string; deliveryStatus: string; createdAt?: Date };

/** A rider's stops the way the round runs: day by day, and in each day the order placed first goes first. */
export function roundByDay<T extends Stop>(stops: T[]) {
  const sorted = [...stops].sort(
    (a, b) =>
      (a.deliveryDate ?? "").localeCompare(b.deliveryDate ?? "") ||
      (NEXT_UP[a.deliveryStatus] ?? 9) - (NEXT_UP[b.deliveryStatus] ?? 9) ||
      (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
  );
  const days: { date: string; stops: T[] }[] = [];
  for (const stop of sorted) {
    const date = stop.deliveryDate ?? "";
    const day = days.at(-1);
    if (day?.date === date) day.stops.push(stop);
    else days.push({ date, stops: [stop] });
  }
  return days;
}
