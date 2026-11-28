import { describe, expect, it } from "vitest";
import { roundByDay } from "../src/lib/operations/stops";

describe("a rider's stops in the order the round runs", () => {
  it("groups by day, the parcel on its way first, then missed ones, then the oldest order", () => {
    const stop = (n: string, deliveryDate: string, placed: string, deliveryStatus = "assigned") => ({
      n,
      deliveryDate,
      createdAt: new Date(placed),
      deliveryStatus,
    });
    const days = roundByDay([
      stop("later order", "2026-11-17", "2026-11-17T09:00:00+05:30"),
      stop("tomorrow", "2026-11-18", "2026-11-16T09:00:00+05:30"),
      stop("first order", "2026-11-17", "2026-11-17T07:00:00+05:30"),
      stop("on its way", "2026-11-17", "2026-11-17T10:00:00+05:30", "out-for-delivery"),
      stop("missed", "2026-11-17", "2026-11-17T08:00:00+05:30", "attempted"),
    ]);
    expect(days.map((day) => [day.date, day.stops.map((s) => s.n)])).toEqual([
      ["2026-11-17", ["on its way", "missed", "first order", "later order"]],
      ["2026-11-18", ["tomorrow"]],
    ]);
  });
});
