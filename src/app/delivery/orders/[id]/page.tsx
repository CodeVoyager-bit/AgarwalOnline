import Link from "next/link";
import { ChevronRight, Phone } from "lucide-react";
import { notFound } from "next/navigation";
import { dayLabel } from "@/lib/commerce/slots";
import { PageHeading } from "@/components/page-heading";
import { requirePage } from "@/lib/auth/session";
import { Order } from "@/lib/commerce/models";
import { objectId } from "@/lib/commerce/service";
import { ActionForm } from "@/components/action-form";
import { PolicyNotice } from "@/components/policy-notice";
import { operationAction } from "@/lib/operations/actions";
import { RIDER_PROBLEMS } from "@/lib/operations/service";
import { evidenceAction } from "@/lib/evidence/actions";
import { UploadedEvidence } from "@/lib/evidence/models";
import { codMethodOf, DeliveryAttempt } from "@/lib/operations/models";
import { PhotoInput } from "@/components/photo-input";
import { RiderContact } from "@/components/rider-contact";
import { StatusPill } from "@/components/status-pill";
import { When } from "@/components/when";
import { formatPrice, noBreakTimes, paymentLabel } from "@/lib/display";
import { inBagOf, lineNotes, type PackedLine } from "@/lib/operations/packing";
import { taxProfile } from "@/lib/tax/profile";
import { doorUpi } from "@/lib/settings/shop";
import { qrPath } from "@/lib/qr";
export const metadata = { title: "Delivery", robots: { index: false } };

/** Why a parcel didn't go: one tap for the usual ones, the rider's own words for the rest. */
const MISSED = [
  "Customer not available",
  "Customer didn’t answer the phone",
  "Customer refused the order",
  "Customer asked to deliver another day",
  "Address not found",
];
const NO_MONEY = "Customer didn’t have the money";

/** A photo that backs up what happened at the door: optional, so it never stands in the way of the main step. */
function PhotoForm({ id, purpose, label }: { id: string; purpose: "delivery" | "failed-delivery"; label: string }) {
  return (
    <ActionForm action={evidenceAction} submit="Upload photo" buttonClassName="secondary-button">
      <input type="hidden" name="purpose" value={purpose} />
      <input type="hidden" name="orderId" value={id} />
      <label>
        {label}
        <PhotoInput />
      </label>
    </ActionForm>
  );
}

function Breadcrumb({ number }: { number: string }) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <Link href="/delivery">My deliveries</Link>
      <ChevronRight size={14} aria-hidden="true" />
      <span aria-current="page">{number}</span>
    </nav>
  );
}

/** What's in the bag, so the rider can answer "is everything there?" at pickup and at the door. */
function Parcel({ o, cod }: { o: InstanceType<typeof Order>; cod: boolean }) {
  return (
    <>
      <h3>In the parcel</h3>
      <ul className="parcel-list">
        {o.items.map((i: PackedLine & { variantId: string }) => (
          <li key={String(i.variantId)}>
            {inBagOf(i) ? `${inBagOf(i)} × ` : ""}
            {i.name} · {i.label}
            {lineNotes(i, cod).map((note) => (
              <small className="line-note" key={note}>
                {note}
              </small>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}

/** A past delivery, to look back on: nothing to do here, and no phone number once the parcel is handed over. */
function Delivered({ o, codMethod }: { o: InstanceType<typeof Order>; codMethod?: "cash" | "upi" }) {
  return (
    <section className="page-container">
      <Breadcrumb number={o.number} />
      <PageHeading eyebrow="Delivered" title={o.number} />
      <div className="panel">
        <h2>{o.address.name}</h2>
        <p>
          {o.address.line}
          <br />
          {[o.address.areaName, o.address.pin].filter(Boolean).join(" · ")}
        </p>
        <p>
          {o.deliveryDate ? dayLabel(o.deliveryDate) : ""} · {noBreakTimes(o.deliveryWindow)}
          {o.bill?.issuedAt && (
            <>
              <br />
              Delivered <When at={o.bill.issuedAt} />
            </>
          )}
        </p>
        <Parcel o={o} cod={false} />
        <h3>Payment</h3>
        <p>
          <strong>{formatPrice(o.totalPaise)}</strong> · {paymentLabel({ ...o.toObject(), codMethod })}
        </p>
      </div>
    </section>
  );
}

const STEP: Record<string, string> = {
  assigned: "Pick up the parcel",
  "out-for-delivery": "On the way",
  attempted: "Couldn’t deliver",
};

export default async function DeliveryOrder({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePage("delivery:assigned");
  const { id } = await params;
  if (!objectId.safeParse(id).success) notFound();
  const o = await Order.findOne({
    _id: id,
    assignedTo: user.id,
    $or: [
      { orderStatus: "confirmed", deliveryStatus: { $in: ["assigned", "out-for-delivery", "attempted"] } },
      { deliveryStatus: "delivered" },
    ],
  });
  if (!o) notFound();
  if (o.deliveryStatus === "delivered") return <Delivered o={o} codMethod={await codMethodOf(o)} />;
  const [evidence, lastAttempt, shop] = await Promise.all([
    UploadedEvidence.find({ orderId: o._id }).sort({ createdAt: -1 }),
    o.deliveryStatus === "attempted" ? DeliveryAttempt.findOne({ orderId: o._id }).sort({ at: -1 }) : null,
    taxProfile(),
  ]);
  const cod = o.paymentMethod === "cod";
  const door = cod ? await doorUpi() : null;
  // UPI at the door, once the shop has a UPI ID: a QR for this order's amount, paid straight to the shop
  const { upiId, accountName } = door ?? { upiId: "", accountName: "" };
  const payee = accountName || shop.legalName || "Agarwal Online";
  const upi =
    cod && upiId
      ? qrPath(
          `upi://pay?${new URLSearchParams({ pa: upiId, pn: payee, am: (o.totalPaise / 100).toFixed(2), cu: "INR", tn: `Order ${o.number}` })
            .toString()
            .replace(/\+/g, "%20")}`,
        )
      : null;
  const phone: string | undefined = o.address.phone || undefined;
  const callShop = shop.phone ? (
    <a className="secondary-button" href={`tel:+91${shop.phone}`}>
      <Phone size={18} aria-hidden="true" /> Call the shop
    </a>
  ) : null;
  return (
    <section className="page-container rider-stop">
      <Breadcrumb number={o.number} />
      <PageHeading
        eyebrow={STEP[o.deliveryStatus]}
        title={o.address.name}
        lead={`${o.number} · ${o.deliveryDate ? dayLabel(o.deliveryDate) : ""} · ${noBreakTimes(o.deliveryWindow)}${
          // the customer asked for privacy: don't say what is inside
          o.incognito ? " · Incognito: plain bag, don’t read the items out" : ""
        }`}
        aside={<StatusPill value={o.deliveryStatus} />}
      />
      <div className="basket-layout">
        <div className="panel">
          <p className="rider-address">
            {o.address.line}
            <br />
            {[o.address.areaName, o.address.pin].filter(Boolean).join(" · ")}
          </p>
          {o.address.instructions && (
            <p className="notice">
              <strong>Note from the customer:</strong> {o.address.instructions}
            </p>
          )}
          <RiderContact address={o.address} number={o.number} rider={user.name} collectPaise={cod ? o.totalPaise : undefined} />
          {!phone && <p className="muted">There is no phone number on this order.</p>}
          <PolicyNotice kind="rider" />
          <p className={`rider-collect${cod ? " is-cod" : ""}`}>
            {cod ? `Collect ${formatPrice(o.totalPaise)}` : "Already paid"}
            <small>{cod ? (upi ? "Cash, or UPI to the shop’s QR below" : "Cash on delivery") : "Paid online: nothing to collect"}</small>
          </p>
          {cod && o.originalTotalPaise != null && (
            <p className="muted">
              The bill changed after packing (it was {formatPrice(o.originalTotalPaise)}): items that weren’t available aren’t
              charged.
            </p>
          )}
          <Parcel o={o} cod={cod} />
          {o.deliveryStatus === "assigned" ? (
            <div className="rider-step">
              <h2>Pick up and set off</h2>
              <p className="muted">
                Check the parcel against the list above, then start: the customer is told you’re on the way
                {phone && " and sent their delivery code"}.
              </p>
              <ActionForm action={operationAction} submit="Start delivery">
                <input type="hidden" name="orderId" value={id} />
                <input type="hidden" name="operation" value="delivery-status" />
                <input type="hidden" name="next" value="out-for-delivery" />
              </ActionForm>
            </div>
          ) : o.deliveryStatus === "out-for-delivery" ? (
            <div className="rider-step form-stack">
              <h2>Hand it over</h2>
              {/* Start delivery's own message goes with its button, so the step says it here */}
              <p className="muted">
                The customer has been told you’re on the way. Their delivery code is on their order page
                {phone && `, and goes by WhatsApp (or SMS) to the phone ending ${phone.slice(-4)} as you start`}.
              </p>
              <p>
                <a href="#missed">Customer not there? Say why and bring it back →</a>
              </p>
              {phone && (
                <ActionForm action={operationAction} submit="Resend the code" buttonClassName="secondary-button">
                  <input type="hidden" name="orderId" value={id} />
                  <input type="hidden" name="operation" value="send-delivery-code" />
                </ActionForm>
              )}
              <ActionForm action={operationAction} submit="Verify code & mark delivered" className="form-stack deliver-form">
                <input type="hidden" name="orderId" value={id} />
                <input type="hidden" name="operation" value="deliver" />
                {/* nothing to type for the cash: the rider confirms the amount below */}
                <input type="hidden" name="cashRupees" value={cod ? (o.totalPaise / 100).toFixed(2) : "0"} />
                {upi && (
                  <>
                    <fieldset className="pay-choice">
                      <legend>How is the customer paying?</legend>
                      <label className="checkbox-label">
                        <input type="radio" name="method" value="cash" defaultChecked /> Cash
                      </label>
                      <label className="checkbox-label">
                        <input type="radio" name="method" value="upi" /> UPI
                      </label>
                    </fieldset>
                    {/* shown once UPI is picked (CSS): the customer scans it, the amount and order are filled in */}
                    <figure className="upi-pay">
                      <svg viewBox={`0 0 ${upi.size} ${upi.size}`} role="img" aria-label={`UPI QR code: pay ${formatPrice(o.totalPaise)} to ${payee}`}>
                        {/* black on white whatever the theme: that's what a phone's camera reads */}
                        <rect width={upi.size} height={upi.size} fill="#fff" />
                        <path d={upi.d} fill="#000" />
                      </svg>
                      <figcaption>
                        <strong>{formatPrice(o.totalPaise)}</strong> to {payee}
                        <small>
                          {upiId} · Order {o.number}. Wait until their app says the payment went through.
                        </small>
                      </figcaption>
                    </figure>
                  </>
                )}
                <label>
                  Customer delivery code
                  <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
                </label>
                <label>
                  <input type="checkbox" required />
                  {!cod ? (
                    "I handed over the complete order."
                  ) : (
                    <>
                      <span className="if-cash">I handed over the complete order and collected {formatPrice(o.totalPaise)} in cash.</span>
                      {upi && (
                        <span className="if-upi">
                          I handed over the complete order, and saw the customer’s UPI payment of {formatPrice(o.totalPaise)} go
                          through.
                        </span>
                      )}
                    </>
                  )}
                </label>
              </ActionForm>
              <p className="muted">
                The customer can’t give you the code (no phone, no internet)? Call the shop: the owner can confirm the delivery.
              </p>
              <PhotoForm id={id} purpose="delivery" label="Photo of the delivery (optional)" />
            </div>
          ) : (
            <div className="rider-step form-stack">
              <h2>Try again, or bring it back</h2>
              {lastAttempt && (
                <p className="notice">
                  Missed <When at={lastAttempt.at} />: {lastAttempt.reason}
                </p>
              )}
              <ActionForm action={operationAction} submit="Try again now">
                <input type="hidden" name="orderId" value={id} />
                <input type="hidden" name="operation" value="delivery-status" />
                <input type="hidden" name="next" value="out-for-delivery" />
              </ActionForm>
              <ActionForm
                action={operationAction}
                submit="Bring it back to the shop"
                buttonClassName="secondary-button"
                confirmMessage="It leaves your list and goes back to the shop, which sends it out again. The customer and the shop are told."
              >
                <input type="hidden" name="orderId" value={id} />
                <input type="hidden" name="operation" value="bring-back" />
              </ActionForm>
            </div>
          )}
          {evidence.length > 0 && (
            <div className="evidence-strip">
              {evidence.map((item, n) => (
                <a key={String(item._id)} href={item.url} target="_blank" rel="noreferrer">
                  View photo {evidence.length - n}
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="rider-side">
          {o.deliveryStatus === "out-for-delivery" && (
            <div className="panel" id="missed">
              <h2>Couldn’t deliver?</h2>
              <ActionForm action={operationAction} submit="Save and tell the customer" buttonClassName="secondary-button" className="form-stack missed-form">
                <input type="hidden" name="orderId" value={id} />
                <input type="hidden" name="operation" value="delivery-status" />
                <input type="hidden" name="next" value="attempted" />
                <fieldset className="pay-choices">
                  <legend>What happened?</legend>
                  {[...MISSED, ...(cod ? [NO_MONEY] : [])].map((reason) => (
                    <label className="checkbox-label" key={reason}>
                      <input type="radio" name="reason" value={reason} required /> {reason}
                    </label>
                  ))}
                  <label className="checkbox-label">
                    <input type="radio" name="reason" value="other" required /> Something else
                  </label>
                </fieldset>
                {/* shown once "Something else" is picked (CSS) */}
                <label className="other-reason">
                  What happened, in your words
                  <textarea name="otherReason" maxLength={500} />
                </label>
                <fieldset className="pay-choices">
                  <legend>What now?</legend>
                  <label className="checkbox-label">
                    <input type="radio" name="then" value="back" defaultChecked />
                    <span>
                      Bring it back to the shop
                      <small>It leaves your list; the shop gives it to a rider again.</small>
                    </span>
                  </label>
                  <label className="checkbox-label">
                    <input type="radio" name="then" value="later" />
                    <span>
                      Try again later
                      <small>It stays on your list.</small>
                    </span>
                  </label>
                </fieldset>
              </ActionForm>
              <PhotoForm id={id} purpose="failed-delivery" label="Photo of the door or parcel (optional)" />
            </div>
          )}
          <div className="panel" id="help">
            <h2>Need help?</h2>
            <p className="muted">Tell the shop what’s wrong: everyone running orders gets it at once.</p>
            <ActionForm action={operationAction} submit="Tell the shop" buttonClassName="secondary-button" className="form-stack problem-form">
              <input type="hidden" name="orderId" value={id} />
              <input type="hidden" name="operation" value="tell-shop" />
              <fieldset className="pay-choices">
                <legend>What’s the problem?</legend>
                {RIDER_PROBLEMS.map((problem) => (
                  <label className="checkbox-label" key={problem}>
                    <input type="radio" name="problem" value={problem} required /> {problem}
                  </label>
                ))}
              </fieldset>
              <label>
                Anything the shop should know (optional)
                <textarea name="note" maxLength={500} />
              </label>
            </ActionForm>
            {callShop}
          </div>
        </div>
      </div>
    </section>
  );
}
