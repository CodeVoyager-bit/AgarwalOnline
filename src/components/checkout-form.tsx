"use client";
import { useState } from "react";
import Link from "next/link";
import { ActionForm } from "./action-form";
import { checkoutAction } from "@/lib/commerce/actions";
import { formatPrice } from "@/lib/display";
import { POLICY_VERSION } from "@/lib/legal/version";
import { LegalText } from "./legal-text";
import { ExpectedDelivery } from "./expected-delivery";

type Option = {
  id: string;
  label: string;
  areaId: string;
  fee: number;
  codLimit: number;
  codEnabled: boolean;
};
export function CheckoutForm({
  addresses,
  delivery,
  cutoffHour,
  subtotal,
  threshold,
  promotionDiscount = 0,
  promotionName,
  defaultAddressId,
  defaultMethod = "cod",
  idempotencyKey,
  onlineEnabled = false,
  coupons,
  people,
  defaultFor,
}: {
  addresses: Option[];
  /** When an order placed now arrives (deliveryPromise); absent while no delivery day is open. */
  delivery?: { today: boolean; now: string; later: string };
  cutoffHour: number;
  subtotal: number;
  threshold: number;
  promotionDiscount?: number;
  promotionName?: string;
  defaultAddressId?: string;
  defaultMethod?: "cod" | "razorpay";
  idempotencyKey: string;
  onlineEnabled?: boolean;
  /** The coupon preview, rendered on the server. */
  coupons?: React.ReactNode;
  /** The buyer's family, adults then children; absent when they have none. */
  people?: { id: string; label: string }[];
  defaultFor?: string;
}) {
  const [method, setMethod] = useState(
    defaultMethod === "razorpay" && onlineEnabled ? "razorpay" : "cod",
  );
  const [addressId, setAddressId] = useState(
    defaultAddressId ?? addresses[0]?.id ?? "",
  );
  const a = addresses.find((a) => a.id === addressId);
  const fee = subtotal >= threshold ? 0 : (a?.fee ?? 0);
  const total = subtotal - promotionDiscount + fee;
  const codBlocked = method === "cod" && a && (!a.codEnabled || total > a.codLimit);
  return (
    <ActionForm
      action={checkoutAction}
      className="form-stack checkout-form"
      // the same order key goes with every retry, so a second tap finds the first order instead of placing another
      offlineMessage="We couldn’t hear back from the store, so your order may or may not have gone through. Tap the button again: the same order is never placed twice."
      // no delivery day open: the button could only fail, and the page says why
      disabled={!delivery}
      submit={
        method === "cod" ? "Confirm Cash on Delivery order" : "Reserve order & continue to payment"
      }
    >
      <div className="checkout-fields">
        <div className="panel">
          <h2>Delivery</h2>
          <label>
            Delivery address
            <select
              name="addressId"
              value={addressId}
              onChange={(e) => setAddressId(e.target.value)}
              required
            >
              {addresses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            <Link href="/account/addresses">Manage saved addresses</Link>
          </p>
          {delivery ? (
            <ExpectedDelivery promise={delivery} cutoffHour={cutoffHour} />
          ) : (
            <p className="error-message" role="status">
              Delivery is closed right now, so the order can’t be placed yet. Please try again later, or{" "}
              <Link href="/account/support">ask the store</Link>.
            </p>
          )}
          {people && (
            <label>
              Who is it for?
              <select name="forId" defaultValue={defaultFor}>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.label}
                  </option>
                ))}
                <option value="">Whole family</option>
                <option value="private">Private (keep out of family spend)</option>
              </select>
              <small className="muted">Shows under this person in Family spend.</small>
            </label>
          )}
          {/* Swiggy's Incognito Mode: out of the history on a shared phone or account (lib/commerce/incognito.ts) */}
          <label className="checkbox-label incognito-choice">
            <input type="checkbox" name="incognito" />
            <span>
              <strong>Incognito order</strong>
              <small className="muted">
                Hides this order from your order history 3 hours after it ends. It also stays out of Buy again,
                suggestions, notifications and Family spend. We keep a record for the bill, as for every order.
              </small>
            </span>
          </label>
        </div>
        <div className="panel">
          <h2>Payment</h2>
          {/* every way to pay is visible at once, each with what it means */}
          <fieldset className="day-picker pay-choices">
            <legend>Payment method</legend>
            {[
              { value: "cod", label: "Cash on Delivery", note: "Pay the delivery partner in cash when your order arrives.", show: true },
              { value: "razorpay", label: "Pay online with Razorpay", note: "Your items are held for 15 minutes while you complete payment.", show: onlineEnabled },
            ]
              .filter((choice) => choice.show)
              .map((choice) => (
                <label key={choice.value} className="checkbox-label">
                  <input
                    type="radio"
                    name="method"
                    value={choice.value}
                    checked={method === choice.value}
                    onChange={() => setMethod(choice.value)}
                  />
                  {choice.label}
                  <small>{choice.note}</small>
                </label>
              ))}
          </fieldset>
          {codBlocked && (
            <p className="error-message">Cash on Delivery is unavailable for this order.</p>
          )}
        </div>
      </div>
      <aside className="panel checkout-summary">
        <h2>Order summary</h2>
        <p>
          Merchandise <strong>{formatPrice(subtotal)}</strong>
        </p>
        {promotionDiscount > 0 && (
          <p className="savings-line">
            {promotionName ?? "Offer"} <strong>−{formatPrice(promotionDiscount)}</strong>
          </p>
        )}
        {coupons}
        <p>
          Delivery <strong>{fee ? formatPrice(fee) : "FREE"}</strong>
        </p>
        <h3 className="summary-total">
          {method === "cod" ? "Total to collect" : "Total to pay"}:{" "}
          {formatPrice(total)}
        </h3>
        <label className="checkbox-label">
          {/* ticking it agrees to this Terms version, which the order keeps */}
          <input type="checkbox" name="termsVersion" value={POLICY_VERSION} required />
          <span>
            {method === "cod"
              ? "I confirm this order, will pay cash on delivery, and agree to the "
              : "I confirm this order, will complete payment online, and agree to the "}
            <LegalText newTab text="[Terms & Conditions](/p/terms-and-conditions) and [Refunds & Cancellations](/p/refunds-and-cancellations) policy." />
          </span>
        </label>
        <p className="muted">Prices and availability are checked again when you confirm.</p>
      </aside>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
    </ActionForm>
  );
}
