import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatIst, formatPrice } from "@/lib/display";
import { orderList, orderTotal } from "@/lib/wholesale/orders";
import { requireBuyer } from "@/lib/wholesale/viewer";
import { ORDER_WORDS } from "@/lib/wholesale/words";

export const metadata: Metadata = { title: "Orders" };

export default async function WholesaleOrders() {
  const { shop } = await requireBuyer("/orders");
  const orders = await orderList({ shopId: shop.id, limit: 100 });
  return (
    <section className="page-container ws-orders">
      <h1>Orders</h1>
      {orders.length ? (
        <ul className="ws-order-list">
          {orders.map((order) => (
            <li key={order.id}>
              <Link href={`/orders/${order.id}`}>
                <span>
                  <strong>{order.number}</strong>
                  <small>{formatIst(order.createdAt, { day: "numeric", month: "short", year: "numeric" })}</small>
                  <small className={`ws-stage${order.status === "answered" ? " is-asking" : order.status === "billed" ? " is-ok" : ""}`}>{ORDER_WORDS[order.status].shop}</small>
                </span>
                {orderTotal(order) > 0 && <strong>{formatPrice(orderTotal(order))}</strong>}
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No orders yet. <Link href="/items">Pick your items</Link> and send us your list.
        </p>
      )}
    </section>
  );
}
