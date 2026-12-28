import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
import { rowsShown, ShowMore } from "@/components/show-more";
import { StatusPill } from "@/components/status-pill";
import { When } from "@/components/when";
import { TestMark } from "@/components/wholesale/parts";
import { formatPrice } from "@/lib/display";
import { isLate, orderList, orderTotal, wantedList, type Order } from "@/lib/wholesale/orders";
import { requireWholesale } from "@/lib/wholesale/page";
import { ORDER_WORDS, type OrderState } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale orders", robots: { index: false } };

const SHOW = { open: "Not finished", sent: "To answer", answered: "Waiting for the shop", agreed: "To pack and bill", billed: "Billed", cancelled: "Cancelled", all: "Every order" } as const;
const PILL: Record<OrderState, string> = { sent: "pending", answered: "processing", agreed: "confirmed", billed: "paid", cancelled: "cancelled" };
// what needs doing first: answer, then pack, then what waits for the shop
const RANK: Record<OrderState, number> = { sent: 0, agreed: 1, answered: 2, billed: 3, cancelled: 3 };
const countOf = (order: Order) => [order.lines.length && `${order.lines.length} ${order.lines.length === 1 ? "item" : "items"}`, order.photoId && "photo"].filter(Boolean).join(" + ");

export default async function WholesaleOrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; only?: string; show?: string }> }) {
  const { manager } = await requireWholesale();
  const params = await searchParams;
  const only = params.only && params.only in SHOW ? (params.only as keyof typeof SHOW) : params.q ? "all" : "open";
  const [orders, wanted] = await Promise.all([orderList({ status: only === "all" ? undefined : only, q: params.q }), manager ? wantedList() : []]);
  if (only === "open") orders.sort((a, b) => RANK[a.status] - RANK[b.status] || (a.status === "sent" ? +a.createdAt - +b.createdAt : 0));
  const page = orders.slice(0, rowsShown(params.show));
  const filtered = Boolean(params.q || params.only);
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Wholesale orders"
        lead="Shops send what they need, you say what there is. A quick answer is what brings them back."
        aside={
          <Link className="primary-button" href="/admin/wholesale/orders/new">
            Add an order
          </Link>
        }
      />
      <FilterBar label="Find wholesale orders" submitLabel="Find" clearHref={filtered ? "/admin/wholesale/orders" : undefined}>
        <label>
          Shop, mobile or order number
          <input name="q" defaultValue={params.q} maxLength={80} placeholder="Sai Stationery" />
        </label>
        <label className="filter-keep">
          Show
          <select name="only" defaultValue={only}>
            {Object.entries(SHOW).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          <strong>{orders.length}</strong> {orders.length === 1 ? "order" : "orders"}
        </span>
      </p>
      <DataTable
        caption="Wholesale orders"
        rows={page}
        exportRows={orders}
        rowKey={(order) => order.id}
        columns={[
          {
            header: "Shop",
            text: (order) => order.shopName,
            cell: (order) => (
              <>
                <Link href={`/admin/wholesale/orders/${order.id}`}>
                  <strong>{order.shopName}</strong>
                </Link>{" "}
                <TestMark test={order.test} />
                <small>
                  {order.number} · {countOf(order)}
                </small>
              </>
            ),
          },
          { header: "Total", numeric: true, text: (order) => orderTotal(order) / 100, cell: (order) => (orderTotal(order) ? formatPrice(orderTotal(order)) : "Not known yet") },
          {
            header: "Came",
            text: (order) => order.createdAt.toISOString(),
            cell: (order) => (
              <span className={isLate(order) ? "wa-late" : undefined}>
                <When at={order.createdAt} />
                {isLate(order) ? ", waiting" : ""}
              </span>
            ),
          },
          { header: "State", text: (order) => ORDER_WORDS[order.status].staff, cell: (order) => <StatusPill value={PILL[order.status]}>{ORDER_WORDS[order.status].staff}</StatusPill> },
        ]}
        empty={
          <EmptyState
            icon={ClipboardList}
            title={filtered ? "No order matches" : "Nothing to answer or pack"}
            body={filtered ? "Try another name, or show every order." : "Orders shops send from their phones come here. Add the ones that come by call, WhatsApp or paper yourself."}
          />
        }
      />
      <ShowMore path="/admin/wholesale/orders" params={params} shown={page.length} total={orders.length} />
      {wanted.length > 0 && (
        <details className="panel wa-low">
          <summary>
            What shops asked for and didn’t get: {wanted.length} {wanted.length === 1 ? "thing" : "things"} in 60 days
          </summary>
          <DataTable
            bare
            caption="Asked for and not available in the last 60 days"
            exportName="Wholesale wanted list"
            rows={wanted}
            rowKey={(row) => row.name}
            columns={[
              { header: "Item", text: (row) => row.name, cell: (row) => <strong>{row.name}</strong> },
              { header: "Short by", text: (row) => row.asked, cell: (row) => row.asked },
              { header: "Shops", numeric: true, cell: (row) => row.shops },
              { header: "Last asked", text: (row) => row.last.toISOString(), cell: (row) => <When at={row.last} /> },
            ]}
          />
        </details>
      )}
    </section>
  );
}
