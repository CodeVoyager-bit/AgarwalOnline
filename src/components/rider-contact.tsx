import { MapPin, MessageCircle, Phone } from "lucide-react";
import { formatPrice } from "@/lib/display";

type Address = { name?: string; phone?: string; line?: string; areaName?: string; pin?: string };

/** Call, WhatsApp and Map for one stop: what a rider taps most, each a thumb-sized button. */
export function RiderContact({
  address,
  number,
  rider,
  collectPaise,
}: {
  address: Address;
  number: string;
  rider: string;
  /** Cash on delivery: the amount the WhatsApp message asks them to keep ready. */
  collectPaise?: number;
}) {
  const name = address.name || "the customer";
  const where = [address.line, address.areaName, address.pin].filter(Boolean).join(" ");
  const hello = `Hello, this is ${rider} from Agarwal Online with your order ${number}. I’ll be there soon: please keep your delivery code ready${
    collectPaise ? ` and ${formatPrice(collectPaise)} to pay` : ""
  }.`;
  return (
    <div className="stop-actions">
      {address.phone && (
        <a className="secondary-button compact-button" href={`tel:+91${address.phone}`} aria-label={`Call ${name}`}>
          <Phone size={18} aria-hidden="true" /> Call
        </a>
      )}
      {address.phone && (
        <a
          className="secondary-button compact-button"
          href={`https://wa.me/91${address.phone}?text=${encodeURIComponent(hello)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`WhatsApp ${name} (opens WhatsApp)`}
        >
          <MessageCircle size={18} aria-hidden="true" /> WhatsApp
        </a>
      )}
      <a
        className="secondary-button compact-button"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Map to ${name}’s address (opens Google Maps)`}
      >
        <MapPin size={18} aria-hidden="true" /> Map
      </a>
    </div>
  );
}
