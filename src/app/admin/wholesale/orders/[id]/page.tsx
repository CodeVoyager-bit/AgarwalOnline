import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { StatusPill } from "@/components/status-pill";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { AnswerOrder } from "@/components/wholesale/order-staff";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { formatIst, formatPrice } from "@/lib/display";
import { agreeOrderAction, cancelOrderAction } from "@/lib/wholesale/actions";
import { wholesaleUrl } from "@/lib/wholesale/host";
import { itemList } from "@/lib/wholesale/items";
import { orderById, orderTotal, standing, type Order } from "@/lib/wholesale/orders";
import { requireWholesale } from "@/lib/wholesale/page";
import { ratesOf, shopById } from "@/lib/wholesale/shops";
import { countWords, ORDER_WORDS, type OrderState } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale order", robots: { index: false } };

const PILL: Record<OrderState, string> = { sent: "pending", answered: "processing", agreed: "confirmed", billed: "paid", cancelled: "cancelled" };

/** What staff send on WhatsApp once an order is answered: what is coming, what isn't, and what to do next. */
function messageFor(order: Order, onSite: boolean) {
  const coming = standing(order).map((line) => `• ${line.name}: ${countWords(line.quantity, line.unit)}${line.ratePaise ? ` × ${formatPrice(line.ratePaise)}` : ""}`);
  const missing = order.lines.flatMap((line) => {
    const short = line.quantity - (line.answerQuantity ?? 0);
    return line.answer === "none" ? [line.name] : line.answer === "only" && short > 0 ? [`${countWords(short, line.unit)} of ${line.name}`] : [];
  });
  return [
    `Order ${order.number}`,
    coming.length ? coming.join("\n") : "Sorry, we don’t have these right now.",
    missing.length && coming.length ? `Not available: ${missing.join(", ")}` : "",
    coming.length ? `Total ${formatPrice(orderTotal(order))}` : "",
    order.reply ?? "",
    order.status === "answered" ? (onSite ? `Please open this and tap OK: ${wholesaleUrl(`/orders/${order.id}`)}` : "Is this OK? Please reply yes.") : order.status === "agreed" ? "We are packing it." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export default async function WholesaleOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireWholesale();
  const { id } = await params;
  const order = await orderById(id);
  if (!order) notFound();
  const open = order.status === "sent" || order.status === "answered" || order.status === "agreed";
  const [shop, items, rates] = await Promise.all([shopById(order.shopId), open ? itemList() : [], open ? ratesOf(order.shopId) : ({} as Record<string, number>)]);
  const step = (
    <>
      <input type="hidden" name="orderId" value={order.id} />
      <input type="hidden" name="turn" value={order.turn} />
    </>
  );
  const answering = <AnswerOrder key={order.turn} order={order} items={items} rates={rates} discountPercent={shop?.discountPercent ?? 0} />;
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Orders", "/admin/wholesale/orders"]]} here={order.number} />
      <PageHeading
        eyebrow={`Wholesale order ${order.number}`}
        title={order.shopName}
        lead={
          <>
            {order.byStaff ? "Added by us" : "Sent from its phone"}, {formatIst(order.createdAt)} {order.shopPhone && <a href={`tel:+91${order.shopPhone}`}>{order.shopPhone}</a>}{" "}
            <StatusPill value={PILL[order.status]}>{ORDER_WORDS[order.status].staff}</StatusPill> <TestMark test={order.test} />
          </>
        }
        aside={
          order.status === "agreed" ? (
            <Link className="primary-button" href={`/admin/wholesale/bill?order=${order.id}`}>
              Make the bill
            </Link>
          ) : order.billId ? (
            <Link className="primary-button" href={`/admin/wholesale/bills/${order.billId}`}>
              Open the bill
            </Link>
          ) : null
        }
      />
      {(order.note || order.photoId) && (
        <section className="panel" aria-label="What the shop wrote">
          {order.note && <p>“{order.note}”</p>}
          {order.photoId && (
            <a className="ws-shop-photo" href={`/api/evidence/${order.photoId}`} target="_blank">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private photo: only staff's own login opens it */}
              <img src={`/api/evidence/${order.photoId}`} alt="The shop’s list" />
            </a>
          )}
          {order.photoId && !order.lines.length && <p className="muted">Everything is on the photo: open it, and add its items below.</p>}
        </section>
      )}
      {order.status === "sent" ? (
        <>
          <p className="muted">If something isn’t there: {order.ifMissing === "send" ? "send the rest" : "ask the shop first"}.</p>
          {answering}
        </>
      ) : (
        <section className="panel" aria-labelledby="lines-title">
          <h2 id="lines-title">{order.status === "agreed" ? "To pack" : order.status === "answered" ? "What we answered" : "The order"}</h2>
          <ul className="wa-lines">
            {order.lines.map((line) => {
              const quantity = line.answer ? (line.answerQuantity ?? 0) : line.quantity;
              const rate = line.answer ? line.answerRatePaise : line.ratePaise;
              return (
                <li key={line.id} className={quantity ? undefined : "is-none"}>
                  <span>
                    <strong>{line.name}</strong>
                    <small>
                      {quantity ? countWords(quantity, line.unit) : "Don’t have"}
                      {quantity > 0 && quantity < line.quantity ? ` of the ${line.quantity} asked for` : ""}
                      {quantity > 0 && rate ? ` × ${formatPrice(rate)}` : ""}
                      {line.added ? " · added by us" : line.ratePaise && rate && quantity && rate > line.ratePaise ? ` · was ${formatPrice(line.ratePaise)}` : ""}
                    </small>
                  </span>
                  <strong className="tnum">{quantity && rate ? formatPrice(quantity * rate) : "–"}</strong>
                </li>
              );
            })}
          </ul>
          <dl className="wa-sums">
            <div className="is-total">
              <dt>Total</dt>
              <dd>{formatPrice(orderTotal(order))}</dd>
            </div>
          </dl>
          {order.reply && <p className="muted">We wrote: “{order.reply}”</p>}
          <div className="wa-print">
            {order.answeredAt && order.status !== "billed" && (
              <WhatsAppButton className="secondary-button" text={messageFor(order, Boolean(shop?.people.length))} to={order.shopPhone}>
                Send the answer on WhatsApp
              </WhatsAppButton>
            )}
            {order.status === "answered" && (
              <ActionForm action={agreeOrderAction} submit="The shop said OK" className="wa-inline">
                {step}
              </ActionForm>
            )}
          </div>
        </section>
      )}
      {(order.status === "answered" || order.status === "agreed") && (
        <details className="wa-more">
          <summary>Change the answer</summary>
          {answering}
        </details>
      )}
      {open && (
        <details className="wa-more">
          <summary>Cancel this order</summary>
          <ActionForm action={cancelOrderAction} submit="Cancel order" buttonClassName="secondary-button danger-button" confirmMessage="The shop is told it was cancelled.">
            {step}
          </ActionForm>
        </details>
      )}
    </section>
  );
}
