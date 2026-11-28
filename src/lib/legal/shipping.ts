import { dateText, daysText, price } from "./format";
import type { LegalBuilder, LegalFacts } from "./types";

function areaRows(f: LegalFacts): [string, string][] {
  return f.areas.map((area) => {
    const fee = `Delivery ${price(area.feePaise)}, free from ${price(f.freeThresholdPaise)}.`;
    const cod = area.codEnabled ? `Cash on delivery up to ${price(area.codLimitPaise)}.` : "No cash on delivery.";
    return [area.name, `${fee} ${cod}`];
  });
}

/* Shipping & Delivery: every number comes from Store settings, so the page changes when the owner does. */
export const shippingDoc: LegalBuilder = {
  en: (f) => ({
    title: "Shipping & Delivery",
    lead: `Where ${f.business.legalName} delivers, what it costs and when your order arrives.`,
    sections: [
      {
        id: "areas",
        title: "Where we deliver",
        blocks: f.areas.length
          ? [
              "We deliver with our own delivery partners to these areas:",
              { rows: areaRows(f) },
              "Check your PIN code on [Check delivery area](/serviceability).",
            ]
          : ["Delivery areas are being set up. Check your PIN code on [Check delivery area](/serviceability)."],
      },
      {
        id: "charges",
        title: "Delivery charges",
        blocks: [
          `${f.areas.length ? "Each area has its delivery charge, shown above." : "Each area has its own delivery charge."} Delivery is free when the items in your basket add up to ${price(f.freeThresholdPaise)} or more. The exact charge is shown at checkout before you confirm.`,
        ],
      },
      {
        id: "times",
        title: "When your order arrives",
        blocks: [
          {
            list: [
              `Orders placed before ${f.cutoff} are expected the same day; later orders on the next delivery day.`,
              "You don't need to pick a time: our delivery partner brings your order as soon as possible. Checkout and your order page show the day to expect it.",
              ...(f.holidays.length ? [`No deliveries on ${daysText(f.holidays, "en")}.`] : []),
              ...(f.blackoutDates.length
                ? [`No deliveries on ${f.blackoutDates.map((date) => dateText(date, "en")).join(", ")}.`]
                : []),
            ],
          },
        ],
      },
      {
        id: "handover",
        title: "Receiving your order",
        blocks: [
          "Your delivery partner brings the order to the address you chose. Give them the 6-digit delivery code only when you have the order: it confirms the delivery. The code is on your order page from the moment you order, and we send the same code to the order's phone number when it leaves the shop. Anyone at the address who has the code can receive it. For cash on delivery, please have the exact amount ready" +
            (f.upiAtDoor ? ", or pay by UPI with the QR code the delivery partner shows you." : "."),
        ],
      },
      {
        id: "problems",
        title: "Delays and failed deliveries",
        blocks: [
          "You can follow your order on its order page. If no one can receive it, we try again or bring it back to the shop; see [Refunds & Cancellations](/p/refunds-and-cancellations). We aren't responsible for delays caused by events outside our control.",
        ],
      },
      {
        id: "schools",
        title: "School orders",
        blocks: [
          "When a school accepts a quotation, the store arranges delivery and billing directly with the school.",
        ],
      },
    ],
  }),
};
