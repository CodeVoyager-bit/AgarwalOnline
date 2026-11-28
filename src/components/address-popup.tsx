"use client";
import { useState } from "react";
import Link from "next/link";
import { MapPinPlus } from "lucide-react";
import { ActionForm } from "./action-form";
import { PhoneInput } from "./phone-input";
import { Modal } from "./modal";
import { addressAction } from "@/lib/commerce/actions";
import { PolicyNotice } from "./policy-notice";
import { DeliveringNote, PinSelect, type PinArea } from "./address-pin-field";

type Area = PinArea;

/**
 * Checkout with no address we can deliver to: the address form pops up over the page, and
 * saving it comes straight back to checkout with the new address picked. Closing it leaves
 * a button on the page to bring it back.
 */
export function AddressPopup({
  areas,
  phone,
  hasAddresses,
  forId,
}: {
  areas: Area[];
  /** Who the order is for (a family member picked in the basket or by Buy the kit), kept through the detour. */
  forId?: string;
  phone?: string;
  /** Saved addresses exist, but none is in an area we deliver to. */
  hasAddresses: boolean;
}) {
  const [open, setOpen] = useState(true);
  // open for new addresses only while there's a PIN code to pick
  const taking = areas.some((area) => area.pincodes.length > 0);
  const title = hasAddresses ? "Add an address we deliver to" : "Where should we deliver?";
  const lead = hasAddresses
    ? "None of your saved addresses is in an area we deliver to yet. Add one that is, and you’ll go straight on to placing your order."
    : "Add your delivery address to place this order. It’s saved for next time.";
  return (
    <div className="panel empty-state">
      <MapPinPlus size={40} strokeWidth={1.5} className="empty-icon" aria-hidden="true" />
      <h2>{title}</h2>
      <p>{lead}</p>
      {taking && (
        <button type="button" className="primary-button" onClick={() => setOpen(true)}>
          Add delivery address
        </button>
      )}
      <Link href="/account/addresses" className="text-button">
        Manage saved addresses
      </Link>
      {open && (
        <Modal eyebrow="Delivery address" title={title} onClose={() => setOpen(false)}>
          {taking ? (
            <>
              <p className="muted">{lead}</p>
              <ActionForm action={addressAction} submit="Save address & continue" className="form-stack address-form">
                <input type="hidden" name="operation" value="create" />
                <input type="hidden" name="then" value="/checkout" />
                {forId && <input type="hidden" name="for" value={forId} />}
                <input type="hidden" name="isDefault" value="on" />
                <DeliveringNote areas={areas} />
                <label>
                  Recipient name
                  <input name="name" minLength={2} maxLength={80} autoComplete="name" required />
                </label>
                <label>
                  Mobile number
                  <PhoneInput
                    autoComplete="tel-national"
                    defaultValue={phone}
                    required
                  />
                </label>
                <label>
                  House, building, street
                  <input name="line" minLength={8} maxLength={250} autoComplete="street-address" required />
                </label>
                {/* the PIN code is picked from the ones we deliver to, and says which area it is */}
                <PinSelect areas={areas} />
                <label>
                  Delivery instructions <small className="muted">Optional: a landmark, gate or floor</small>
                  <textarea name="instructions" maxLength={300} rows={2} />
                </label>
                <PolicyNotice kind="address" />
              </ActionForm>
            </>
          ) : (
            <p>
              We aren’t taking deliveries just yet: the store is still setting up its delivery areas. Please check
              back soon, or <Link href="/account/support">ask the store</Link>.
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
