"use client";
import { useEffect, useState } from "react";
import { Truck } from "lucide-react";
import { minutesUntilCutoff } from "@/lib/display";

/**
 * When an order placed now arrives: shoppers don't choose a time, the rider comes as soon as possible.
 * `promise` is from deliveryPromise(), which skips holidays and closed dates. A page left open past the
 * same-day cutoff moves on to the next day by itself; the order is dated by the server when it's placed.
 */
export function ExpectedDelivery({
  promise,
  cutoffHour,
}: {
  promise: { today: boolean; now: string; later: string };
  cutoffHour: number;
}) {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    const sync = () => setPassed(promise.today && minutesUntilCutoff(cutoffHour) <= 0);
    sync();
    const timer = window.setInterval(sync, 60_000);
    return () => window.clearInterval(timer);
  }, [promise.today, cutoffHour]);
  return (
    <div className="delivery-eta" role="status">
      <Truck size={22} aria-hidden="true" />
      <p>
        <strong>Expected delivery: {passed ? promise.later : promise.now}</strong>
        <span>We’ll bring it as soon as possible.</span>
      </p>
    </div>
  );
}
