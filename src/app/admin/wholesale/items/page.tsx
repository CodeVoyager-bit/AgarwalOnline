import Link from "next/link";
import { Boxes } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
import { rowsShown, ShowMore } from "@/components/show-more";
import { ItemPhoto, TestMark } from "@/components/wholesale/parts";
import { formatPrice } from "@/lib/display";
import { itemList } from "@/lib/wholesale/items";
import { requireWholesale } from "@/lib/wholesale/page";
import { packingWords } from "@/lib/wholesale/rates";
import { unitWords } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale items & rates", robots: { index: false } };

const SHOW = { "no-rate": "No rate yet", "no-gst": "No GST rate", off: "Not available now", test: "Test items" } as const;

export default async function WholesaleItemsPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; only?: string; show?: string }> }) {
  const { owner, mode } = await requireWholesale("wholesale:manage");
  const params = await searchParams;
  const all = await itemList({ owner });
  const words = (params.q ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const categories = [...new Set(all.flatMap((item) => item.category ?? []))].sort();
  const items = all.filter((item) => {
    const text = `${item.name} ${item.unitNote ?? ""} ${item.shortCode ?? ""} ${item.barcode ?? ""} ${item.category ?? ""}`.toLowerCase();
    if (!words.every((word) => text.includes(word))) return false;
    if (params.category && item.category !== params.category) return false;
    if (params.only === "no-rate") return !item.slabs.length;
    if (params.only === "no-gst") return item.gstRatePercent == null;
    if (params.only === "off") return !item.available;
    if (params.only === "test") return item.test;
    return true;
  });
  const page = items.slice(0, rowsShown(params.show));
  const filtered = Boolean(words.length || params.category || params.only);
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Wholesale items & rates"
        lead="Agarwal Stores’ own list. Changing it never changes Agarwal Online, and the other way round."
        aside={
          <div className="wa-actions">
            <Link className="primary-button" href="/admin/wholesale/items/new">
              Add an item
            </Link>
            {owner && (
              <>
                <Link className="secondary-button" href="/admin/wholesale/items/copy">
                  Copy from Agarwal Online
                </Link>
                <Link className="secondary-button" href="/admin/wholesale/items/sheet">
                  Excel
                </Link>
              </>
            )}
          </div>
        }
      />
      <FilterBar label="Find wholesale items" submitLabel="Find" clearHref={filtered ? "/admin/wholesale/items" : undefined}>
        <label>
          Name, short code or barcode
          <input name="q" defaultValue={params.q} maxLength={80} placeholder="Reynolds" />
        </label>
        <label className="filter-keep">
          Category
          <select name="category" defaultValue={params.category ?? ""}>
            <option value="">All</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Show
          <select name="only" defaultValue={params.only ?? ""}>
            <option value="">Everything</option>
            {Object.entries(SHOW)
              .filter(([value]) => value !== "test" || all.some((item) => item.test))
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          <strong>{items.length}</strong> {items.length === 1 ? "item" : "items"}
          {filtered ? " found" : ""}
          {!filtered && all.some((item) => !item.slabs.length) ? `, ${all.filter((item) => !item.slabs.length).length} with no rate yet` : ""}
        </span>
      </p>
      <DataTable
        caption="Wholesale items with their rate, MRP and GST"
        exportName="Wholesale items"
        rows={page}
        exportRows={items}
        rowKey={(item) => item.id}
        columns={[
          {
            header: "Item",
            text: (item) => [item.name, item.unitNote].filter(Boolean).join(" "),
            cell: (item) => (
              <span className="wa-item">
                <ItemPhoto src={item.photo} />
                <span>
                  <Link href={`/admin/wholesale/items/${item.id}`}>
                    <strong>{item.name}</strong>
                  </Link>
                  <small className="wa-sub">
                    {unitWords(item.unit, item.unitNote)}
                    {item.shortCode ? ` · ${item.shortCode}` : ""}
                    {!item.available ? " · not available now" : ""}
                  </small>
                  {mode === "live" && <TestMark test={item.test} />}
                </span>
              </span>
            ),
          },
          {
            header: "Rate",
            text: (item) => (item.slabs[0] ? item.slabs[0].pricePaise / 100 : ""),
            cell: (item) =>
              item.slabs.length ? (
                <>
                  {formatPrice(item.slabs[0].pricePaise)}
                  <small className="wa-sub">
                    {item.slabs.slice(1).map((slab) => `${slab.minQuantity}+ at ${formatPrice(slab.pricePaise)}`).join(", ") || packingWords(item)}
                  </small>
                </>
              ) : (
                <span className="muted">No rate yet</span>
              ),
          },
          { header: "MRP", numeric: true, text: (item) => (item.mrpPaise ? item.mrpPaise / 100 : ""), cell: (item) => (item.mrpPaise ? formatPrice(item.mrpPaise) : "–") },
          ...(owner
            ? [
                {
                  header: "Cost",
                  numeric: true,
                  phone: "hide" as const,
                  text: (item: (typeof page)[number]) => (item.costPaise ? item.costPaise / 100 : ""),
                  cell: (item: (typeof page)[number]) => (item.costPaise ? formatPrice(item.costPaise) : "–"),
                },
              ]
            : []),
          { header: "GST", numeric: true, cell: (item) => (item.gstRatePercent == null ? <span className="muted">Not set</span> : `${item.gstRatePercent}%`) },
        ]}
        empty={
          <EmptyState
            icon={Boxes}
            title={filtered ? "No item matches" : "No items yet"}
            body={filtered ? "Try fewer words, or clear the filters." : owner ? "Copy some from Agarwal Online to start, or add your own." : "Add the first one."}
            action={
              filtered ? undefined : (
                <Link className="primary-button" href={owner ? "/admin/wholesale/items/copy" : "/admin/wholesale/items/new"}>
                  {owner ? "Copy from Agarwal Online" : "Add an item"}
                </Link>
              )
            }
          />
        }
      />
      <ShowMore path="/admin/wholesale/items" params={params} shown={page.length} total={items.length} />
    </section>
  );
}
