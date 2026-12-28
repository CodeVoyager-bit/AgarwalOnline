import Link from "next/link";
import { notFound } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { TallyGrid } from "@/components/tally-grid";
import { istDate } from "@/lib/commerce/delivery";
import { formatIst, formatPrice } from "@/lib/display";
import { openSheet, sentEntries } from "@/lib/tally/book";
import { requireTallyPage } from "@/lib/tally/host";
import { showDay } from "@/lib/tally/sheets";
export const metadata = { title: "Sheet" };

type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string; q?: string }> };

/** One sheet: the rows to type, or (?show=sent) the entries that are in files already. */
export default async function TallySheetPage({ params, searchParams }: Params) {
  await requireTallyPage();
  const [{ id }, asked] = await Promise.all([params, searchParams]);
  const book = await openSheet(id);
  if (!book) notFound();
  const { sheet, sent } = book;
  const showSent = asked.show === "sent";
  const q = asked.q?.trim().slice(0, 80) ?? "";
  const past = showSent ? await sentEntries(id, q) : null;
  return (
    <section className="page-container tally-wide">
      <div className="tally-sheet-head">
        <h1>{sheet.name}</h1>
        {(sent > 0 || showSent) && (
          <nav aria-label={`${sheet.name}: rows`}>
            <Link href={`/sheets/${id}`} aria-current={showSent ? undefined : "page"}>
              To send
            </Link>
            <Link href={`/sheets/${id}?show=sent`} aria-current={showSent ? "page" : undefined}>
              In files ({sent.toLocaleString("en-IN")})
            </Link>
          </nav>
        )}
      </div>
      {past ? (
        <>
          <FilterBar label="Find entries" clearHref={q ? `/sheets/${id}?show=sent` : undefined}>
            <input type="hidden" name="show" value="sent" />
            <label>
              Search
              <input type="search" name="q" defaultValue={q} placeholder="Name, bill number or details" maxLength={80} />
            </label>
          </FilterBar>
          <p className="results-line" role="status">
            <span>
              <strong>{past.total.toLocaleString("en-IN")}</strong> {past.total === 1 ? "entry" : "entries"}
              {past.total > past.rows.length && ` · the newest ${past.rows.length} are here; search to find the rest`}
            </span>
          </p>
          <DataTable
            caption={`${sheet.name}: entries in files`}
            exportName={sheet.name}
            rows={past.rows}
            rowKey={(entry) => entry.id}
            columns={[
              { header: "Name", cell: ({ voucher }) => voucher.party },
              { header: "Date", cell: ({ voucher }) => showDay(voucher.date) },
              { header: "Type", cell: ({ voucher }) => voucher.type },
              { header: "Number", cell: ({ voucher }) => voucher.reference ?? voucher.number ?? "" },
              { header: "Details", cell: ({ voucher }) => voucher.narration },
              { header: "Amount", numeric: true, text: ({ voucher }) => voucher.totalPaise / 100, cell: ({ voucher }) => formatPrice(voucher.totalPaise) },
              { header: "File made", cell: ({ fileAt }) => formatIst(fileAt) },
            ]}
            empty={<p className="muted">{q ? "Nothing matches." : "Nothing from this sheet is in a file yet."}</p>}
          />
        </>
      ) : (
        <TallyGrid key={id} book={book} today={istDate(new Date())} />
      )}
    </section>
  );
}
