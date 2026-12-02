"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { PackageOpen, Plus } from "lucide-react";
import { productImages } from "@/lib/catalog/images";
import { formatPrice } from "@/lib/display";
import { normalizeSearch, searchWords } from "@/lib/catalog/search";
import { CatalogAdminNav } from "@/components/catalog-admin-nav";
import { PageHeading } from "@/components/page-heading";
import { FilterBar } from "@/components/filter-bar";
import { DataTable } from "@/components/data-table";
import { ShowMore, rowsShown } from "@/components/show-more";
import { EmptyState } from "@/components/empty-state";
import { StatusPill } from "@/components/status-pill";
import { AisleIcon } from "@/components/aisle-icon";

const STATUSES = [
  ["published", "Live in the shop"],
  ["pending", "Waiting for approval"],
  ["approved", "Approved, not live"],
  ["draft", "Draft"],
  ["rejected", "Rejected"],
] as const;

export type ProductRow = {
  id: string;
  slug: string;
  name: string;
  nameMr: string;
  brand: string;
  image?: string;
  categorySlug: string;
  category?: { slug: string; name: string };
  providerId: string;
  providerName?: string;
  status: string;
  showToSchools: boolean;
  showToCustomers: boolean;
  aliases: string[];
  packs: { sku: string; pricePaise: number; mrpPaise: number }[];
  available: number;
  low: boolean;
};

/** Changes the address without asking the server; useSearchParams follows it, and the list redraws at once. */
const showAt = (href: string) => {
  window.history.replaceState(null, "", href);
  return true;
};

/** The staff product list: searched and filtered on this device, so it answers as fast as you type. */
export function ProductList({
  rows,
  categories,
  providers,
}: {
  rows: ProductRow[];
  categories: { slug: string; name: string }[];
  providers: { id: string; name: string; town: string }[];
}) {
  const address = useSearchParams();
  const params: Record<string, string | undefined> = Object.fromEntries(address);
  const box = useRef<HTMLElement>(null);
  // the boxes show what the address says, after Back or Clear too
  useEffect(() => {
    for (const field of box.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("form [name]") ?? [])
      if (field !== document.activeElement) field.value = address.get(field.name) ?? "";
  }, [address]);
  const texts = useMemo(
    () =>
      new Map(
        rows.map((row) => [
          row.id,
          normalizeSearch([row.name, row.nameMr, row.brand, row.category?.name ?? "", ...row.aliases, ...row.packs.map((pack) => pack.sku)].join(" ")),
        ]),
      ),
    [rows],
  );
  const q = params.q?.trim();
  // every word typed must be found, in any order, as the shop's search does: plurals, the shop's synonyms
  // (vahi, kalam) and Marathi aliases count, and so does the category's name ("namkeen" finds every sev)
  const words = q ? searchWords(q) : [];
  const shown = rows.filter(
    (row) =>
      words.every((alternatives) => alternatives.some((word) => texts.get(row.id)!.includes(word))) &&
      (!params.category || row.category?.slug === params.category) &&
      (!params.provider || (params.provider === "own" ? !row.providerId : row.providerId === params.provider)) &&
      (!params.status || row.status === params.status) &&
      (params.stock !== "low" || row.low) &&
      (params.stock !== "out" || row.available === 0) &&
      (!params.audience ||
        (params.audience === "schools" && row.showToSchools) ||
        (params.audience === "schools-only" && row.showToSchools && !row.showToCustomers) ||
        (params.audience === "customers-only" && !row.showToSchools)),
  );
  const filtered = Boolean(q || params.category || params.provider || params.status || params.stock || params.audience);
  const page = shown.slice(0, rowsShown(params.show));
  return (
    <section className="page-container" ref={box}>
      <PageHeading
        eyebrow="Run the store"
        title="Products"
        lead="Everything on your shelves. Open a product to change its details, photos or prices."
        aside={
          <Link href="/admin/products/new" className="primary-button">
            <Plus size={18} aria-hidden="true" /> Add a product
          </Link>
        }
      />
      <CatalogAdminNav />
      {params.deleted && (
        <p className="success-message" role="status">
          Product deleted. Past orders and bills keep it.
        </p>
      )}
      <FilterBar navigate={showAt} label="Filter products" submitLabel="Show products" clearHref={filtered ? "/admin/products" : undefined}>
        <label>
          Search <small>name, brand or category</small>
          <input name="q" defaultValue={params.q} maxLength={80} />
        </label>
        <label className="filter-keep">
          Category
          <select name="category" defaultValue={params.category ?? ""}>
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        {providers.length > 0 && (
          <label>
            Provided by
            <select name="provider" defaultValue={params.provider ?? ""}>
              <option value="">Anyone</option>
              <option value="own">Our own stock</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}, {provider.town}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Stock
          <select name="stock" defaultValue={params.stock ?? ""}>
            <option value="">Any stock</option>
            <option value="low">Running low or sold out</option>
            <option value="out">Sold out</option>
          </select>
        </label>
        <label>
          Who sees it
          <select name="audience" defaultValue={params.audience ?? ""}>
            <option value="">Everyone</option>
            <option value="customers-only">Customers only</option>
            <option value="schools">Offered to schools</option>
            <option value="schools-only">Schools only</option>
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={params.status ?? ""}>
            <option value="">Any status</option>
            {STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          {shown.length > page.length ? (
            <>
              Showing <strong>{page.length}</strong> of {shown.length} products
            </>
          ) : (
            <>
              <strong>{shown.length}</strong> of {rows.length} products
            </>
          )}
        </span>
      </p>
      <DataTable
        caption="Products with price, stock and status"
        rows={page}
        exportName="Products"
        exportRows={shown}
        rowKey={(row) => row.id}
        columns={[
          {
            header: "Product",
            cell: (product) => {
              const image = product.image ?? productImages[product.slug];
              return (
                <span className="product-cell">
                  <span className={`product-thumb${image ? "" : " quiet"}`}>
                    {image ? (
                      <Image src={image} alt="" width={44} height={44} />
                    ) : (
                      <AisleIcon slug={product.categorySlug} />
                    )}
                  </span>
                  <span>
                    <Link href={`/admin/products/${product.id}`}>{product.name}</Link>
                    <small>
                      {product.category?.name ?? product.categorySlug}
                      {product.brand ? ` · ${product.brand}` : ""}
                      {product.providerName ? ` · from ${product.providerName}` : ""}
                      {product.showToSchools ? (product.showToCustomers ? " · Schools too" : " · Schools only") : ""}
                    </small>
                  </span>
                </span>
              );
            },
          },
          {
            header: "Price",
            numeric: true,
            cell: ({ packs }) =>
              packs.length === 0 ? (
                "No pack yet"
              ) : packs.length === 1 ? (
                <>
                  {formatPrice(packs[0].pricePaise)}
                  {packs[0].mrpPaise > packs[0].pricePaise && <del> {formatPrice(packs[0].mrpPaise)}</del>}
                </>
              ) : (
                `${packs.length} packs from ${formatPrice(Math.min(...packs.map((pack) => pack.pricePaise)))}`
              ),
          },
          {
            header: "In stock",
            numeric: true,
            cell: ({ available: count, low }) =>
              count === 0 ? (
                <StatusPill tone="bad">Sold out</StatusPill>
              ) : low ? (
                <StatusPill tone="warn">{count} left</StatusPill>
              ) : (
                count
              ),
          },
          {
            header: "Status",
            cell: (product) => (
              <StatusPill value={product.status}>
                {STATUSES.find(([value]) => value === product.status)?.[1] ?? product.status}
              </StatusPill>
            ),
          },
        ]}
        empty={
          <EmptyState
            icon={PackageOpen}
            title={filtered ? "No products match" : "No products yet"}
            body={filtered ? "Try another name, category or stock filter." : "Add your first product to start selling."}
            action={
              filtered ? (
                <Link href="/admin/products" className="secondary-button">
                  Clear filters
                </Link>
              ) : (
                <Link href="/admin/products/new" className="primary-button">
                  Add a product
                </Link>
              )
            }
            heading="h3"
          />
        }
      />
      {/* more rows are already here: the link's address changes without a trip to the server */}
      <div
        onClickCapture={(event) => {
          const link = (event.target as HTMLElement).closest("a");
          if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          showAt(link.getAttribute("href")!);
        }}
      >
        <ShowMore path="/admin/products" params={params} shown={page.length} total={shown.length} />
      </div>
    </section>
  );
}
