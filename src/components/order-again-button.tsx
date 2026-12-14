"use client";
import Link from "next/link";
import { Check } from "lucide-react";
import { orderAgainAction } from "@/lib/catalog/order-again-action";
import { ActionForm } from "./action-form";
import { useBasket } from "./basket";

/** One tap puts the order's packs in the basket; once they are all there it says so and leads to the basket instead. */
export function OrderAgainButton({
  orderId,
  wants,
  labels,
}: {
  orderId: string;
  wants: { variantId: string; quantity: number }[];
  labels: { add: string; inBasket: string; view: string };
}) {
  const { lines } = useBasket();
  const allIn = wants.every((want) => (lines[want.variantId]?.quantity ?? 0) >= want.quantity);
  if (allIn)
    return (
      <div className="again-done">
        <p role="status">
          <Check size={18} aria-hidden="true" />
          {labels.inBasket}
        </p>
        <Link href="/cart" className="primary-button">
          {labels.view}
        </Link>
      </div>
    );
  return (
    <ActionForm action={orderAgainAction} submit={labels.add} className="again-form">
      <input type="hidden" name="orderId" value={orderId} />
    </ActionForm>
  );
}
