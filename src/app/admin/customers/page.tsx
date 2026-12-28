import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { ShowMore, rowsShown } from "@/components/show-more";
import { EmptyState } from "@/components/empty-state";
import { formatPrice } from "@/lib/display";
import { UsersRound } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { User } from "@/lib/db/models";
import { Address, Order } from "@/lib/commerce/models";
import { PageHeading } from "@/components/page-heading";
import { FilterBar } from "@/components/filter-bar";
import { escapeRegex } from "@/lib/escape-regex";
import { hasPermission } from "@/lib/auth/permissions";
import { wholesalers } from "@/lib/wholesale/shops";
import { wholesaleOn } from "@/lib/wholesale/switches";
export const metadata = { title: "Customers", robots: { index: false } };


export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; show?: string; kind?: string }>;
}) {
  const me = await requirePage("order:manage");
  const params = await searchParams;
  // their shops, once there is a wholesale side to see
  const trade = hasPermission(me.roles, "wholesale:manage") && (await wholesaleOn()) ? await wholesalers() : null;
  const onlyTrade = Boolean(trade && params.kind === "wholesale");
  const { q = "" } = params;
  const term = q.trim().slice(0, 80);
  const customers = await User.find({
    roles: "customer",
    ...(onlyTrade ? { _id: { $in: [...trade!.keys()] } } : {}),
    ...(term
      ? {
          $or: [
            { name: new RegExp(escapeRegex(term), "i") },
            { phone: new RegExp(escapeRegex(term)) },
          ],
        }
      : {}),
  })
    .sort({ createdAt: -1 })
    .select("name phone")
    .lean();
  const ids = customers.map((customer) => customer._id);
  const [orders, addresses] = await Promise.all([
    Order.find({ customerId: { $in: ids } })
      .select("customerId number totalPaise paymentStatus createdAt")
      .sort({ createdAt: -1 })
      .lean(),
    Address.find({ customerId: { $in: ids } }).select("customerId").lean(),
  ]);
  const ordersBy = Map.groupBy(orders, (order) => String(order.customerId));
  const addressesBy = Map.groupBy(addresses, (address) => String(address.customerId));
  const ordersFor = (id: unknown) => ordersBy.get(String(id)) ?? [];
  const page = customers.slice(0, rowsShown(params.show));
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Customers"
        lead="Who orders from the store, how much and how recently, for support and delivery questions."
      />
      <FilterBar label="Find customers" submitLabel="Find" clearHref={term || onlyTrade ? "/admin/customers" : undefined}>
        <label>
          Name or phone
          <input name="q" defaultValue={term} maxLength={80} placeholder="Priya or 98765" />
        </label>
        {trade && (
          <label>
            Who
            <select name="kind" defaultValue={onlyTrade ? "wholesale" : ""}>
              <option value="">Everyone</option>
              <option value="wholesale">Wholesalers</option>
            </select>
          </label>
        )}
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          {customers.length > page.length ? (
            <>
              Showing <strong>{page.length}</strong> of {customers.length} customers
            </>
          ) : (
            <>
              <strong>{customers.length}</strong> {customers.length === 1 ? "customer" : "customers"}
            </>
          )}
          {term ? ` matching “${term}”` : ", newest first"}
        </span>
      </p>
      <DataTable
        caption="Customers with order counts, paid value, saved addresses and their latest order"
        exportName="Customers"
        rows={page}
        exportRows={customers}
        rowKey={(customer) => String(customer._id)}
        columns={[
          {
            header: "Customer",
            cell: (customer) => (
              <>
                <strong>{customer.name}</strong>
                <small>
                  {customer.phone ? (
                    <a href={`tel:+91${customer.phone}`}>+91 {customer.phone}</a>
                  ) : (
                    "Google sign-in, no mobile yet"
                  )}
                </small>
                {trade?.has(String(customer._id)) && (
                  <small>
                    Wholesaler: <Link href={`/admin/wholesale/shops/${trade.get(String(customer._id))!.id}`}>{trade.get(String(customer._id))!.name}</Link>
                  </small>
                )}
              </>
            ),
          },
          {
            header: "Orders",
            numeric: true,
            cell: (customer) => ordersFor(customer._id).length,
          },
          {
            header: "Paid value",
            numeric: true,
            cell: (customer) =>
              formatPrice(
                ordersFor(customer._id)
                  .filter((order) =>
                    ["paid", "partially-refunded", "refunded"].includes(
                      order.paymentStatus,
                    ),
                  )
                  .reduce((sum, order) => sum + order.totalPaise, 0),
              ),
          },
          {
            header: "Addresses",
            numeric: true,
            cell: (customer) => addressesBy.get(String(customer._id))?.length ?? 0,
          },
          {
            header: "Last order",
            cell: (customer) => {
              const latest = ordersFor(customer._id)[0];
              return latest ? (
                <Link href={`/admin/orders/${latest._id}`}>{latest.number}</Link>
              ) : (
                "—"
              );
            },
          },
        ]}
        empty={
          <EmptyState
            icon={UsersRound}
            title="No matching customers"
            body="Try another name or phone number."
          />
        }
      />
      <ShowMore path="/admin/customers" params={params} shown={page.length} total={customers.length} />
    </section>
  );
}
