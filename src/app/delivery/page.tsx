import Link from "next/link";
import { dayLabel } from "@/lib/commerce/slots";
import { ChevronRight, PackageCheck, Phone, Route } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requirePage } from "@/lib/auth/session";
import { Order } from "@/lib/commerce/models";
import { objectId } from "@/lib/commerce/service";
import { CashHandover, CODCollection, DeliveryAttempt } from "@/lib/operations/models";
import { operationAction } from "@/lib/operations/actions";
import { shopSettings } from "@/lib/settings/shop";
import { taxProfile } from "@/lib/tax/profile";
import { ActionForm } from "@/components/action-form";
import { When } from "@/components/when";
import { roundByDay } from "@/lib/operations/stops";
import { istDate, ASAP_WINDOW } from "@/lib/commerce/delivery";
import { PageHeading } from "@/components/page-heading";
import { RefreshStaffCounts } from "@/components/refresh-staff-counts";
import { RiderContact } from "@/components/rider-contact";
import { StatusPill } from "@/components/status-pill";
import { StatTiles } from "@/components/stat-tiles";
import { formatPrice, noBreakTimes } from "@/lib/display";
export const metadata = { title: "My deliveries", robots: { index: false } };

/** What the rider just did on a stop that has now left the list, said at the top of it. */
async function justDone(riderId: string, { done, back, started, of }: { done?: string; back?: string; started?: string; of?: string }) {
  if (started !== undefined) {
    const n = Number(started);
    const total = Number(of);
    if (!Number.isInteger(n) || !Number.isInteger(total) || n < 0 || total < n || total > 99) return null;
    return n === total
      ? `${n} ${n === 1 ? "delivery" : "deliveries"} on the way: each customer has been told and sent their code.`
      : `${n} of ${total} deliveries on the way. The others have changed: look at your list.`;
  }
  const id = done ?? back;
  if (!id || !objectId.safeParse(id).success) return null;
  if (back) {
    // off the rider now: theirs if they were the one who missed it
    const [order, theirs] = await Promise.all([
      Order.findById(id).select("number deliveryStatus"),
      DeliveryAttempt.exists({ orderId: id, partnerId: riderId }),
    ]);
    return theirs && order?.deliveryStatus === "unassigned"
      ? `${order.number} is off your list. Bring the parcel back to the shop: the customer and the shop have been told, and the shop will send it out again.`
      : null;
  }
  const order = await Order.findOne({ _id: id, assignedTo: riderId }).select("number totalPaise paymentMethod deliveryStatus");
  if (order?.deliveryStatus !== "delivered") return null;
  if (order.paymentMethod !== "cod") return `Delivered ${order.number}.`;
  return (await CODCollection.exists({ orderId: order._id, method: "upi" }))
    ? `Delivered ${order.number}. ${formatPrice(order.totalPaise)} was paid by UPI: nothing to hand over.`
    : `Delivered ${order.number}. ${formatPrice(order.totalPaise)} cash is with you: hand it over at the shop.`;
}

/** Today's stops done out of all of today's, as a ring. */
function Ring({ done, total }: { done: number; total: number }) {
  const r = 52;
  const around = 2 * Math.PI * r;
  return (
    <svg className="rider-ring" viewBox="0 0 120 120" role="img" aria-label={`${done} of ${total} stops delivered today`}>
      <circle cx="60" cy="60" r={r} className="rider-ring-track" />
      <circle
        cx="60"
        cy="60"
        r={r}
        className="rider-ring-done"
        strokeDasharray={around}
        strokeDashoffset={total ? around * (1 - done / total) : around}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="60" className="rider-ring-count">
        {done}/{total}
      </text>
      <text x="60" y="80" className="rider-ring-label">
        delivered
      </text>
    </svg>
  );
}

type Collected = { collectedPaise?: number; method?: string }[];
type Handover = { _id: unknown; amountPaise: number; createdAt: Date; confirmedAt?: Date; confirmedBy?: unknown };
type Cash = { orderId: unknown; collectedPaise: number; handoverId?: unknown }[];
const total = (rows: { collectedPaise?: number; amountPaise?: number }[]) =>
  rows.reduce((n, c) => n + (c.collectedPaise ?? c.amountPaise ?? 0), 0);

/** The Cash tab: what came in today, what is still with the rider and the handovers to the shop. */
function CashTab({
  money,
  inPocket,
  deliveredToday,
}: {
  money: [Collected, Handover[], { riderPay: number }];
  inPocket: Cash;
  deliveredToday: number;
}) {
  const [collectedToday, handovers, { riderPay }] = money;
  const cashToday = total(collectedToday.filter((c) => c.method !== "upi"));
  const upiToday = total(collectedToday.filter((c) => c.method === "upi"));
  const waiting = handovers.filter((h) => !h.confirmedAt);
  return (
    <div className="rider-board">
      <section className="panel rider-money" id="cash" aria-labelledby="rider-money">
        <h2 id="rider-money">
          Collected today <strong>{formatPrice(cashToday + upiToday)}</strong>
        </h2>
        <dl>
          <div>
            <dt>Cash collected</dt>
            <dd>{formatPrice(cashToday)}</dd>
          </div>
          <div>
            <dt>UPI at the door</dt>
            <dd>{formatPrice(upiToday)}</dd>
          </div>
          {/* only when the shop pays per delivery (Settings → Defaults) */}
          {riderPay > 0 && (
            <div>
              <dt>Earned today</dt>
              <dd>{formatPrice(deliveredToday * riderPay)}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className="panel rider-money" aria-labelledby="rider-pocket">
        <h2 id="rider-pocket">Cash with you</h2>
        <div className="rider-pocket">
          {inPocket.length ? (
            <>
              <p>
                <strong>{formatPrice(total(inPocket))}</strong> from{" "}
                {inPocket.map((c) => (c.orderId as { number?: string })?.number).join(", ")}.
              </p>
              <ActionForm
                action={operationAction}
                submit={`I’m handing over ${formatPrice(total(inPocket))}`}
                confirmMessage={`Hand over ${formatPrice(total(inPocket))} at the counter? The shop counts it and confirms.`}
              >
                <input type="hidden" name="operation" value="start-handover" />
              </ActionForm>
            </>
          ) : (
            <p>No cash with you right now.</p>
          )}
          {waiting.map((h) => (
            <p className="notice" key={String(h._id)}>
              {formatPrice(h.amountPaise)} handed over <When at={h.createdAt} />: waiting for the shop to confirm.
            </p>
          ))}
        </div>
        {handovers.some((h) => h.confirmedAt) && (
          <>
            <h3>Past handovers</h3>
            <ul className="settings-list">
              {handovers
                .filter((h) => h.confirmedAt)
                .map((h) => (
                  <li key={String(h._id)}>
                    <strong>{formatPrice(h.amountPaise)}</strong>
                    <small>
                      Confirmed by {(h.confirmedBy as { name?: string })?.name ?? "the shop"} <When at={h.confirmedAt as Date} />
                    </small>
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** The History tab: the last week and month in numbers, then what was delivered and what wasn't. */
function HistoryTab({
  past,
  cash,
}: {
  past: [
    { _id: unknown; number: string; deliveryDate?: string; totalPaise: number; paymentMethod: string }[],
    { orderId: unknown }[],
    { _id: unknown; orderId?: { number?: string } | null; reason?: string; at: Date }[],
    number,
    number,
    number,
    { riderPay: number },
  ];
  cash: Cash;
}) {
  const [history, paidByUpi, attempts, week, month, missedMonth, { riderPay }] = past;
  const upiOrders = new Set(paidByUpi.map((c) => String(c.orderId)));
  // cash not settled yet: still in the rider's pocket, or handed over and waiting for the shop to count it
  const unsettled = new Map(cash.map((c) => [String((c.orderId as { _id: unknown })?._id ?? c.orderId), c]));
  return (
    <>
      <StatTiles
        items={[
          { label: "Delivered, last 7 days", value: week },
          { label: "Delivered, last 30 days", value: month },
          { label: "Couldn’t deliver, last 30 days", value: missedMonth },
          ...(riderPay > 0 ? [{ label: "Earned, last 30 days", value: formatPrice(month * riderPay) }] : []),
        ]}
      />
      <h2 id="delivered">Recently delivered</h2>
      {history.length ? (
        <ul className="settings-list">
          {history.map((o) => {
            const cashNow = unsettled.get(String(o._id));
            return (
              <li key={String(o._id)}>
                <Link href={`/delivery/orders/${o._id}`}>
                  <strong>{o.number}</strong> · View details
                </Link>
                <small>
                  {o.deliveryDate ? dayLabel(o.deliveryDate) : ""}
                  {o.paymentMethod !== "cod" && " · Paid online"}
                  {o.paymentMethod === "cod" && upiOrders.has(String(o._id)) && ` · ${formatPrice(o.totalPaise)} paid by UPI`}
                  {o.paymentMethod === "cod" &&
                    !upiOrders.has(String(o._id)) &&
                    ` · ${formatPrice(cashNow?.collectedPaise ?? o.totalPaise)} cash ${
                      !cashNow ? "settled" : cashNow.handoverId ? "handed over, waiting for the shop" : "with you"
                    }`}
                </small>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={PackageCheck} title="No completed deliveries yet" body="Finished drops are listed here at the end of the round." heading="h3" />
      )}
      <h2>Couldn’t deliver</h2>
      {attempts.length ? (
        <ul className="settings-list">
          {attempts.map((a) => (
            <li key={String(a._id)}>
              <strong>{a.orderId?.number ?? "An order"}</strong>
              <small>
                {a.reason} · <When at={a.at} />
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No missed deliveries. Keep it up.</p>
      )}
    </>
  );
}

const TABS = [
  ["stops", "Stops"],
  ["cash", "Cash"],
  ["history", "History"],
] as const;
type Tab = (typeof TABS)[number][0];
const DAY = 24 * 60 * 60 * 1000;
/** Google Maps takes an origin (their position), up to 9 stops in between and a last stop. */
const roundInMaps = (stops: { address: { line?: string; areaName?: string; pin?: string } }[]) => {
  const where = (o: (typeof stops)[number]) => [o.address.line, o.address.areaName, o.address.pin].filter(Boolean).join(" ");
  const list = stops.slice(0, 10).map(where);
  const query = new URLSearchParams({ api: "1", destination: list.at(-1)!, travelmode: "driving" });
  if (list.length > 1) query.set("waypoints", list.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${query}`;
};

export default async function Delivery({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; back?: string; started?: string; of?: string; tab?: string }>;
}) {
  const user = await requirePage("delivery:assigned");
  const params = await searchParams;
  const tab: Tab = TABS.some(([key]) => key === params.tab) ? (params.tab as Tab) : "stops";
  const now = new Date();
  const today = istDate(now);
  const dayStart = new Date(`${today}T00:00:00+05:30`);
  const since = (days: number) => new Date(now.getTime() - days * DAY);
  const onCash = tab === "cash";
  const onHistory = tab === "history";
  const [orders, cash, deliveredToday, missedToday, message, shop, money, past] = await Promise.all([
    Order.find({
      assignedTo: user.id,
      orderStatus: "confirmed",
      deliveryStatus: { $in: ["assigned", "out-for-delivery", "attempted"] },
    }).select("number deliveryDate deliveryWindow deliveryStatus totalPaise paymentMethod address createdAt"),
    // cash only: UPI at the door went straight to the shop
    CODCollection.find({ collectorId: user.id, reconciledAt: null, method: { $ne: "upi" } })
      .select("orderId collectedPaise handoverId")
      .populate("orderId", "number"),
    // the bill is issued the moment a parcel is handed over, so it dates the delivery itself
    Order.countDocuments({ assignedTo: user.id, deliveryStatus: "delivered", "bill.issuedAt": { $gte: dayStart } }),
    DeliveryAttempt.countDocuments({ partnerId: user.id, at: { $gte: dayStart } }),
    justDone(user.id, params),
    taxProfile(),
    // the Cash tab: what came in today, and the handovers
    onCash
      ? Promise.all([
          CODCollection.find({ collectorId: user.id, collectedAt: { $gte: dayStart } }).select("collectedPaise method"),
          CashHandover.find({ riderId: user.id }).sort({ createdAt: -1 }).limit(10).populate("confirmedBy", "name"),
          shopSettings("defaults"),
        ])
      : null,
    // the History tab: the last month, what was delivered and what wasn't
    onHistory
      ? Promise.all([
          Order.find({ assignedTo: user.id, deliveryStatus: "delivered" })
            .select("number deliveryDate totalPaise paymentMethod")
            .sort({ updatedAt: -1 })
            .limit(30),
          CODCollection.find({ collectorId: user.id, method: "upi" }).sort({ collectedAt: -1 }).limit(30).select("orderId"),
          DeliveryAttempt.find({ partnerId: user.id }).sort({ at: -1 }).limit(15).populate("orderId", "number"),
          Order.countDocuments({ assignedTo: user.id, deliveryStatus: "delivered", "bill.issuedAt": { $gte: since(7) } }),
          Order.countDocuments({ assignedTo: user.id, deliveryStatus: "delivered", "bill.issuedAt": { $gte: since(30) } }),
          DeliveryAttempt.countDocuments({ partnerId: user.id, at: { $gte: since(30) } }),
          shopSettings("defaults"),
        ])
      : null,
  ]);
  const sum = total;
  const inPocket = cash.filter((c) => !c.handoverId);
  const days = roundByDay(orders);
  // today's round: stops due today or already late (tomorrow's are listed, but aren't today's work)
  const dueNow = days.filter((day) => !day.date || day.date <= today).flatMap((day) => day.stops);
  const count = (status: string) => dueNow.filter((o) => o.deliveryStatus === status).length;
  const toPickUp = count("assigned");
  const next = dueNow[0];
  const dateLine = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(now);
  const tabNote: Record<Tab, string | number | undefined> = {
    stops: orders.length || undefined,
    cash: inPocket.length ? formatPrice(sum(inPocket)) : undefined,
    history: undefined,
  };
  return (
    <section className="page-container rider-home">
      <PageHeading
        eyebrow={dateLine}
        title={`Hello, ${user.name}`}
        lead="Your round for today: the next stop, the money you’re carrying and what’s done."
        aside={
          shop.phone && (
            <a className="secondary-button" href={`tel:+91${shop.phone}`}>
              <Phone size={18} aria-hidden="true" /> Call the shop
            </a>
          )
        }
      />
      {message && (
        <p className="success-message" role="status">
          {message}
          {/* the stop just left the list: the Deliveries badge says so at once */}
          <RefreshStaffCounts />
        </p>
      )}
      <nav className="rider-tabs" aria-label="Your deliveries">
        {TABS.map(([key, label]) => (
          <Link key={key} href={key === "stops" ? "/delivery" : `/delivery?tab=${key}`} aria-current={tab === key ? "page" : undefined}>
            {label}
            {tabNote[key] !== undefined && <b>{tabNote[key]}</b>}
          </Link>
        ))}
      </nav>
      {tab === "stops" && (
        <>
          <div className="rider-board">
            <section className="panel rider-progress" aria-labelledby="rider-progress">
              <h2 id="rider-progress">Today’s progress</h2>
              <div className="rider-progress-body">
                <Ring done={deliveredToday} total={deliveredToday + dueNow.length} />
                <ul className="rider-counts">
                  <li>
                    <Link href="/delivery?tab=history">
                      Delivered <strong>{deliveredToday}</strong> <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                  <li>
                    <a href="#stops">
                      On the way <strong>{count("out-for-delivery")}</strong> <ChevronRight size={16} aria-hidden="true" />
                    </a>
                  </li>
                  <li>
                    <a href="#stops">
                      To pick up <strong>{toPickUp}</strong> <ChevronRight size={16} aria-hidden="true" />
                    </a>
                  </li>
                  <li className={missedToday ? "is-warn" : undefined}>
                    <Link href="/delivery?tab=history">
                      Couldn’t deliver <strong>{missedToday}</strong> <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                </ul>
              </div>
            </section>
            <section className="panel rider-round" aria-labelledby="rider-round">
              <h2 id="rider-round">Your round</h2>
              <p>
                <strong>{dueNow.length}</strong> {dueNow.length === 1 ? "stop" : "stops"} due today
                {toPickUp > 0 && <>, {toPickUp} to pick up</>}.
              </p>
              {/* one tap for the whole round once every parcel is in the bag */}
              {toPickUp > 1 && (
                <ActionForm
                  action={operationAction}
                  submit={`Start all ${toPickUp}`}
                  buttonClassName="primary-button"
                  confirmMessage={`Only once all ${toPickUp} parcels due today are with you. Each customer is told their order is on the way and sent their delivery code.`}
                >
                  <input type="hidden" name="operation" value="start-round" />
                </ActionForm>
              )}
              {dueNow.length > 1 && (
                <a className="secondary-button" href={roundInMaps(dueNow)} target="_blank" rel="noopener noreferrer">
                  <Route size={18} aria-hidden="true" /> Open the round in Maps
                </a>
              )}
              <p className="rider-pocket-line">
                {inPocket.length ? (
                  <>
                    <strong>{formatPrice(sum(inPocket))}</strong> cash with you. <Link href="/delivery?tab=cash">Hand it over</Link>
                  </>
                ) : (
                  "No cash with you right now."
                )}
              </p>
            </section>
          </div>
          <h2 id="stops" className="rider-stops-head">
            Your stops
          </h2>
          {days.length ? (
            days.map((day) => (
              <section key={day.date} aria-label={dayLabel(day.date)}>
                <h3>
                  {dayLabel(day.date)}
                  {day.date < today && " · late"}
                </h3>
                <div className="stop-list">
                  {day.stops.map((o) => (
                    // the call and map buttons sit beside the stop's link, not inside it
                    <div className={`panel stop-row${o === next ? " is-next" : ""}`} key={String(o._id)}>
                      <Link className="stop-main" href={`/delivery/orders/${o._id}`}>
                        <span>
                          {o === next && <em className="stop-next">Next stop</em>}
                          <strong>{o.address.name}</strong>
                          {o.address.line && <small className="stop-address">{o.address.line}</small>}
                          <small>
                            {o.address.areaName ? `${o.address.areaName} · ` : ""}
                            {/* only an order placed for a time slot, before slots went, has a time to say */}
                            {o.deliveryWindow && o.deliveryWindow !== ASAP_WINDOW ? `${noBreakTimes(o.deliveryWindow)} · ` : ""}
                            <span className="nowrap">{o.number}</span>
                          </small>
                        </span>
                        <StatusPill value={o.deliveryStatus} />
                        <strong className="stop-collect">
                          {o.paymentMethod === "cod" ? `Collect ${formatPrice(o.totalPaise)}` : "Already paid"} →
                        </strong>
                      </Link>
                      <RiderContact
                        address={o.address}
                        number={o.number}
                        rider={user.name}
                        collectPaise={o.paymentMethod === "cod" ? o.totalPaise : undefined}
                      />
                    </div>
                  ))}
                </div>
              </section>
            ))
          ) : (
            <EmptyState
              icon={PackageCheck}
              title="You’re all caught up"
              body="New deliveries appear here as soon as the shop gives them to you."
              heading="h3"
            />
          )}
        </>
      )}
      {onCash && money && <CashTab money={money as never} inPocket={inPocket} deliveredToday={deliveredToday} />}
      {onHistory && past && <HistoryTab past={past as never} cash={cash} />}
    </section>
  );
}
