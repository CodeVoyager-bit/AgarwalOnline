import Link from "next/link";
import { Store } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
import { rowsShown, ShowMore } from "@/components/show-more";
import { StatusPill } from "@/components/status-pill";
import { TestMark } from "@/components/wholesale/parts";
import { formatIst, formatPrice } from "@/lib/display";
import { requireWholesale } from "@/lib/wholesale/page";
import { shopList } from "@/lib/wholesale/shops";
import { SHOP_STATE_LABELS } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale shops & khata", robots: { index: false } };

const DAY = { day: "numeric", month: "short" } as const;
const SHOW = { pending: "To approve", owes: "Owes money", late: "Late", paused: "Paused or declined" } as const;

export default async function WholesaleShopsPage({ searchParams }: { searchParams: Promise<{ q?: string; only?: string; show?: string }> }) {
  const { owner } = await requireWholesale("wholesale:manage");
  const params = await searchParams;
  const all = await shopList();
  const words = (params.q ?? "").trim().toLowerCase();
  const shops = all.filter((shop) => {
    if (words && ![shop.name, shop.ownerName, shop.town, shop.gstin, ...shop.phones].some((value) => value?.toLowerCase().includes(words))) return false;
    if (params.only === "pending") return shop.status === "pending" || Boolean(shop.asking);
    if (params.only === "owes") return shop.owedPaise > 0;
    if (params.only === "late") return shop.latePaise > 0;
    if (params.only === "paused") return shop.status === "paused" || shop.status === "declined";
    return true;
  });
  // who has to be answered first, then who is late, then by name
  const rank = (shop: (typeof all)[number]) => (shop.status === "pending" || shop.asking ? 0 : shop.latePaise ? 1 : 2);
  shops.sort((a, b) => rank(a) - rank(b));
  const page = shops.slice(0, rowsShown(params.show));
  const filtered = Boolean(words || params.only);
  const owed = all.reduce((sum, shop) => sum + Math.max(0, shop.owedPaise), 0);
  const late = all.reduce((sum, shop) => sum + shop.latePaise, 0);
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Wholesale shops & khata"
        lead="Everyone who buys wholesale, and what each one owes."
        aside={
          <div className="wa-actions">
            {owner && (
              <Link className="primary-button" href="/admin/wholesale/shops/invite">
                Invite a shop
              </Link>
            )}
            <Link className={owner ? "secondary-button" : "primary-button"} href="/admin/wholesale/shops/new">
              Add a shop
            </Link>
            {owner && (
              <Link className="secondary-button" href="/admin/wholesale/shops/sheet">
                Excel
              </Link>
            )}
          </div>
        }
      />
      <FilterBar label="Find wholesale shops" submitLabel="Find" clearHref={filtered ? "/admin/wholesale/shops" : undefined}>
        <label>
          Name, number, town or GSTIN
          <input name="q" defaultValue={params.q} maxLength={80} placeholder="Sai Stationery" />
        </label>
        <label className="filter-keep">
          Show
          <select name="only" defaultValue={params.only ?? ""}>
            <option value="">All shops</option>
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
          <strong>{shops.length}</strong> {shops.length === 1 ? "shop" : "shops"}
          {owed ? ` · ${formatPrice(owed)} to come` : ""}
          {late ? `, ${formatPrice(late)} of it late` : ""}
        </span>
      </p>
      <DataTable
        caption="Wholesale shops with what they owe"
        exportName="Wholesale shops"
        rows={page}
        exportRows={shops}
        rowKey={(shop) => shop.id}
        columns={[
          {
            header: "Shop",
            text: (shop) => shop.name,
            cell: (shop) => (
              <>
                <Link href={`/admin/wholesale/shops/${shop.id}`}>
                  <strong>{shop.name}</strong>
                </Link>{" "}
                <TestMark test={shop.test} />
                <small>{[shop.town, shop.phones[0]].filter(Boolean).join(" · ") || "No number yet"}</small>
              </>
            ),
          },
          {
            header: "Owes",
            numeric: true,
            text: (shop) => shop.owedPaise / 100,
            cell: (shop) =>
              shop.owedPaise > 0 ? (
                <>
                  <strong>{formatPrice(shop.owedPaise)}</strong>
                  {shop.latePaise > 0 ? <small className="wa-late">{formatPrice(shop.latePaise)} late</small> : shop.nextDue ? <small>by {formatIst(shop.nextDue, DAY)}</small> : null}
                </>
              ) : shop.owedPaise < 0 ? (
                `${formatPrice(-shop.owedPaise)} in advance`
              ) : (
                "Clear"
              ),
          },
          {
            header: "Udhaar limit",
            numeric: true,
            text: (shop) => shop.creditLimitPaise / 100,
            cell: (shop) => (shop.creditLimitPaise ? `${formatPrice(shop.creditLimitPaise)}, ${shop.creditDays} days` : "Pays at once"),
          },
          {
            header: "Orders by phone",
            phone: "hide",
            text: (shop) => (shop.people.length ? "Yes" : "No"),
            cell: (shop) => (shop.people.length ? `${shop.people.length} ${shop.people.length === 1 ? "person" : "people"}` : "Not yet"),
          },
          {
            header: "Account",
            text: (shop) => SHOP_STATE_LABELS[shop.status],
            cell: (shop) => <StatusPill value={shop.asking ? "pending" : shop.status}>{shop.asking ? "Someone asks to join" : SHOP_STATE_LABELS[shop.status]}</StatusPill>,
          },
        ]}
        empty={
          <EmptyState
            icon={Store}
            title={filtered ? "No shop matches" : "No shops yet"}
            body={filtered ? "Try another name or number." : "Add the shops you sell to today, or invite one and it fills in its own details."}
          />
        }
      />
      <ShowMore path="/admin/wholesale/shops" params={params} shown={page.length} total={shops.length} />
    </section>
  );
}
