import type { Metadata } from "next";
import Link from "next/link";
import { KhataLines } from "@/components/wholesale/khata";
import { formatIst, formatPrice } from "@/lib/display";
import { qrPath } from "@/lib/qr";
import { doorUpi } from "@/lib/settings/shop";
import { taxProfile } from "@/lib/tax/profile";
import { billsOfShop } from "@/lib/wholesale/bills";
import { khataOf } from "@/lib/wholesale/khata-service";
import { requireBuyer } from "@/lib/wholesale/viewer";

export const metadata: Metadata = { title: "Khata" };
const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

export default async function WholesaleKhata() {
  const { shop } = await requireBuyer("/khata");
  const [{ entries, state }, door, bills, seller] = await Promise.all([khataOf(shop.id), doorUpi(), billsOfShop(shop.id), taxProfile()]);
  const numbers = Object.fromEntries(bills.map((bill) => [bill.id, bill.number]));
  const owed = Math.max(0, state.owedPaise);
  const pay =
    door && owed
      ? `upi://pay?${new URLSearchParams({ pa: door.upiId, pn: door.accountName || seller.legalName, am: (owed / 100).toFixed(2), cu: "INR", tn: `Khata ${shop.name}`.slice(0, 40) }).toString().replace(/\+/g, "%20")}`
      : null;
  const qr = pay ? qrPath(pay) : null;
  return (
    <section className="page-container ws-khata">
      <h1>Khata</h1>
      <div className={`ws-khata-total${state.latePaise ? " is-late" : ""}`}>
        <p>
          <small>{state.owedPaise < 0 ? "Paid in advance" : "To pay"}</small>
          <strong>{formatPrice(Math.abs(state.owedPaise))}</strong>
        </p>
        <ul>
          {state.latePaise > 0 && <li className="is-late">{formatPrice(state.latePaise)} is late</li>}
          {state.nextDue && !state.latePaise && <li>Pay by {formatIst(state.nextDue, DAY)}</li>}
          {shop.creditLimitPaise > 0 && (
            <li>
              {formatPrice(Math.max(0, shop.creditLimitPaise - state.owedPaise))} left of your {formatPrice(shop.creditLimitPaise)} limit, {shop.creditDays} days
            </li>
          )}
        </ul>
      </div>
      {pay && qr && door && (
        <details className="panel ws-upi">
          <summary>Pay {formatPrice(owed)} by UPI</summary>
          <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={`UPI QR code for ${formatPrice(owed)}`}>
            {/* black on white whatever the theme: that's what a phone's camera reads */}
            <rect width={qr.size} height={qr.size} fill="#fff" />
            <path d={qr.d} fill="#000" />
          </svg>
          <p>
            Scan it from another phone, or pay to <strong>{door.upiId}</strong>.
          </p>
          <p>
            <a className="primary-button" href={pay}>
              Open my UPI app
            </a>
          </p>
          <p className="muted">We write it in your khata once the money reaches us.</p>
        </details>
      )}
      {state.open.length > 0 && (
        <section aria-labelledby="open-title">
          <h2 id="open-title">Still to pay</h2>
          <ul className="ws-khata-lines">
            {state.open.map((entry) => (
              <li key={entry.id}>
                <span>
                  {entry.billId && numbers[entry.billId] ? <Link href={`/bills/${entry.billId}`}>Bill {numbers[entry.billId]}</Link> : `Added on ${formatIst(entry.at, DAY)}`}
                  <small className={entry.late ? "is-late" : undefined}>
                    {[entry.dueAt && `${entry.late ? "Was due" : "Pay by"} ${formatIst(entry.dueAt, DAY)}`, entry.leftPaise < entry.amountPaise && `${formatPrice(entry.amountPaise - entry.leftPaise)} already paid`].filter(Boolean).join(" · ")}
                  </small>
                </span>
                <strong>{formatPrice(entry.leftPaise)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      {bills.length > 0 && (
        <section aria-labelledby="bills-title">
          <h2 id="bills-title">Bills</h2>
          <ul className="ws-khata-lines">
            {bills.map((bill) => (
              <li key={bill.id}>
                <span>
                  <Link href={`/bills/${bill.id}`}>{bill.number}</Link>
                  <small>
                    {formatIst(bill.createdAt, DAY)}
                    {bill.kind === "return" && " · goods returned"}
                    {bill.cancelled && " · cancelled"}
                  </small>
                </span>
                <strong>{formatPrice(bill.totalPaise)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="all-title">
        <h2 id="all-title">Everything in your khata</h2>
        {entries.length ? <KhataLines entries={entries} numbers={numbers} billHref="/bills" /> : <p className="muted">Nothing yet. Bills you take on udhaar and money you pay are written here.</p>}
      </section>
    </section>
  );
}
