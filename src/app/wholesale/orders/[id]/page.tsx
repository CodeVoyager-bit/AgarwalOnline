import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AgainButton } from "@/components/wholesale/my-list";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { formatIst, formatPrice } from "@/lib/display";
import { itemList } from "@/lib/wholesale/items";
import { orderById, orderTotal } from "@/lib/wholesale/orders";
import { shopAgreesAction, shopCancelsAction } from "@/lib/wholesale/shop-actions";
import { requireBuyer } from "@/lib/wholesale/viewer";
import { countWords, ORDER_WORDS } from "@/lib/wholesale/words";

export const metadata: Metadata = { title: "Order" };

export default async function WholesaleOrder({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ id }, { sent }] = await Promise.all([params, searchParams]);
  const { shop, phone } = await requireBuyer(`/orders/${id}`);
  // another shop's order is no order at all
  const order = await orderById(id, shop.id);
  if (!order) notFound();
  const available = new Set((await itemList()).flatMap((item) => (item.available ? [item.id] : [])));
  const again = Object.fromEntries(order.lines.flatMap((line) => (line.itemId && available.has(line.itemId) ? [[line.itemId, line.quantity]] : [])));
  const total = orderTotal(order);
  const answered = order.lines.some((line) => line.answer);
  const fields = (
    <>
      <input type="hidden" name="orderId" value={order.id} />
      <input type="hidden" name="turn" value={order.turn} />
    </>
  );
  return (
    <section className="page-container ws-orders">
      <Crumbs trail={[["Orders", "/orders"]]} here={order.number} />
      <h1>
        Order {order.number} <TestMark test={order.test} />
      </h1>
      {sent && order.status === "sent" && (
        <p role="status" className="success-message">
          We have your list. We check what is available and answer here.
        </p>
      )}
      <p className={`ws-stage ws-order-stage${order.status === "answered" ? " is-asking" : order.status === "billed" ? " is-ok" : ""}`}>{ORDER_WORDS[order.status].shop}</p>
      {order.reply && <p className="notice">{order.reply}</p>}
      <ul className="ws-order-lines">
        {order.lines.map((line) => {
          const quantity = line.answer ? (line.answerQuantity ?? 0) : line.quantity;
          const rate = line.answer ? line.answerRatePaise : line.ratePaise;
          return (
            <li key={line.id} className={line.answer === "none" ? "is-missing" : undefined}>
              <span>
                {line.name}
                <small>
                  {countWords(quantity || line.quantity, line.unit)}
                  {rate && quantity ? ` × ${formatPrice(rate)}` : ""}
                </small>
                {line.answer === "none" && <small className="is-late">Not available now</small>}
                {line.answer === "only" && <small className="is-late">You asked for {line.quantity}</small>}
                {line.added && <small className="is-new">Added by us</small>}
                {line.answer && line.ratePaise && rate && rate > line.ratePaise && quantity > 0 && <small className="is-late">The rate was {formatPrice(line.ratePaise)}</small>}
              </span>
              <strong>{quantity === 0 ? "–" : rate ? formatPrice(rate * quantity) : "We’ll tell you"}</strong>
            </li>
          );
        })}
      </ul>
      {total > 0 && (
        <p className="ws-sum">
          <span>{answered || order.lines.every((line) => line.ratePaise) ? "Total" : "So far"}</span>
          <strong>{formatPrice(total)}</strong>
        </p>
      )}
      {order.photoId && (
        <details className="ws-write">
          <summary>The photo you sent</summary>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private photo behind the sign-in, which the image resizer can't open */}
          <img className="ws-sent-photo" src={`/api/evidence/${order.photoId}`} alt="Your paper list" loading="lazy" />
        </details>
      )}
      {order.note && <p className="muted">You wrote: {order.note}</p>}
      <div className="ws-order-actions">
        {order.status === "answered" && (
          <ActionForm action={shopAgreesAction} submit="OK, pack it">
            {fields}
          </ActionForm>
        )}
        {order.billId && (
          <Link className="primary-button" href={`/bills/${order.billId}`}>
            See the bill
          </Link>
        )}
        {["billed", "cancelled"].includes(order.status) && Object.keys(again).length > 0 && <AgainButton lines={again} />}
        {["sent", "answered"].includes(order.status) && (
          <ActionForm action={shopCancelsAction} submit="Cancel this order" buttonClassName="secondary-button" confirmMessage="We won’t pack anything from it.">
            {fields}
          </ActionForm>
        )}
      </div>
      <p className="muted">
        Sent on {formatIst(order.createdAt, { dateStyle: "medium", timeStyle: "short" })}
        {order.byStaff && ", written down by us"}.
        {order.status === "agreed" && phone && (
          <>
            {" "}
            To change something now, <a href={`tel:+91${phone}`}>call {phone}</a>.
          </>
        )}
      </p>
    </section>
  );
}
