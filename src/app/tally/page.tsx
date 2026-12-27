import Link from "next/link";
import { BookOpenText, Download } from "lucide-react";
import { istDate } from "@/lib/commerce/delivery";
import { formatIst, formatPrice } from "@/lib/display";
import { hasPermission } from "@/lib/auth/permissions";
import { getEnv } from "@/lib/env";
import { makeTallyFileAction } from "@/lib/tally/actions";
import { requireTallyPage } from "@/lib/tally/host";
import { tallyOverview } from "@/lib/tally/service";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
export const metadata = { title: "Bills" };

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const rupees = (paise: number) => paise / 100;
const day = (at: Date | string) => formatIst(at, { dateStyle: "medium" });

export default async function TallyBillsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireTallyPage();
  const thisMonth = istDate(new Date()).slice(0, 7);
  const asked = (await searchParams).month ?? "";
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) ? asked : thisMonth;
  const { settings, unnamed, unrated, ready, held, waiting, files, byHand, providerBills } = await tallyOverview(month);
  const monthName = new Date(`${month}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  return (
    <section className="page-container">
      <PageHeading
        title="Bills"
        lead="Put the website’s bills into one file and import it into TallyPrime, instead of typing each one."
        aside={
          // it stays once there's nothing left to send: it's what says the file was made
          settings ? (
            <ActionForm
              action={makeTallyFileAction}
              submit={ready.length ? `Make a file with ${count(ready.length, "bill")}` : "Make a file"}
              disabled={!ready.length}
              className="form-stack inline-grant"
            >
              {null}
            </ActionForm>
          ) : null
        }
      />
      {!settings ? (
        <p className="notice">
          Before the first file, <Link href="/ledgers">fill in the ledger names</Link> and the day to start
          from.
        </p>
      ) : (
        <p className="results-line" role="status">
          <span>
            <strong>{count(ready.length, "bill")}</strong> ready for the next file
            {held > 0 && (
              <>
                {" "}
                · <strong>{held}</strong> waiting
              </>
            )}{" "}
            · bills since {day(settings.startDate)}
          </span>
        </p>
      )}
      {(unnamed > 0 || unrated > 0) && (
        <p className="notice">
          {[unnamed > 0 && `${count(unnamed, "pack has", "packs have")} no name in Tally`, unrated > 0 && `${count(unrated, "product has", "products have")} no GST rate`]
            .filter(Boolean)
            .join(", and ")}
          .{" "}
          {unnamed > 0 && (
            <>
              <Link href="/names">Fill in the names</Link>.{" "}
            </>
          )}
          {unrated > 0 && (
            <>
              A bill given without a GST rate has to be typed into Tally by hand:{" "}
              <Link href="/names?show=unrated">see which products</Link>.{" "}
              {hasPermission(user.roles, "settings:write") ? (
                <>
                  Rates are set in <a href={`${getEnv().APP_ORIGIN}/admin/inventory?sheet=1#stock-sheet`}>Agarwal Online’s stock sheet</a>.
                </>
              ) : (
                "Only the owner can set a rate."
              )}
            </>
          )}
        </p>
      )}
      {waiting.length > 0 && (
        <section className="tally-part" aria-labelledby="waiting-title">
          <h2 id="waiting-title">What bills are waiting for</h2>
          <DataTable
            caption="Names to fill in before the waiting bills can go in a file"
            exportName="Tally names missing"
            rows={waiting}
            rowKey={(item) => item.key}
            columns={[
              {
                header: "Missing",
                text: (item) => item.name,
                cell: (item) => (
                  <Link href={item.packId ? "/names?show=waiting" : "/ledgers"}>{item.name}</Link>
                ),
              },
              { header: "What to fill in", cell: (item) => (item.packId ? "The pack’s name in Tally" : "The ledger’s name in Tally") },
              { header: "Bills waiting", numeric: true, cell: (item) => item.bills },
            ]}
          />
        </section>
      )}
      <section className="tally-part" aria-labelledby="files-title">
        <h2 id="files-title">Files made</h2>
        <DataTable
          caption="Files made for Tally, newest first"
          exportName="Tally files"
          rows={files}
          rowKey={(file) => file.fileAt.toISOString()}
          columns={[
            { header: "Made", cell: (file) => formatIst(file.fileAt) },
            {
              header: "Bills from",
              cell: (file) => {
                const [first, last] = [day(file.first), day(file.last)];
                return first === last ? first : `${first} to ${last}`;
              },
            },
            { header: "Bills", numeric: true, cell: (file) => file.bills },
            { header: "Total", numeric: true, text: (file) => rupees(file.totalPaise), cell: (file) => formatPrice(file.totalPaise) },
            {
              header: "Action",
              cell: (file) => (
                // no `download` attribute: if the file can't be made, its page says why
                <a className="secondary-button compact-button" href={`/api/staff/export/tally?file=${file.fileAt.toISOString()}`}>
                  <Download size={16} aria-hidden="true" /> Download
                </a>
              ),
            },
          ]}
          empty={
            <EmptyState
              icon={BookOpenText}
              title="No files yet"
              body="Once a bill is ready, make a file here and download it. Each bill goes in one file only."
              heading="h3"
            />
          }
        />
        <details className="panel create-staff">
          <summary>How to import a file into Tally</summary>
          <ol>
            <li>Back up your company in Tally first.</li>
            <li>Open the company, press Alt+O (Import) and choose Transactions.</li>
            <li>Choose XML as the format, pick the downloaded file and import it.</li>
            <li>Open the Day Book and check the number of bills and the total against the list above.</li>
          </ol>
          <p className="muted">Import each file once. Importing it again can enter the same bills twice, depending on your Tally settings.</p>
        </details>
      </section>
      <section className="tally-part" aria-labelledby="hand-title">
        <h2 id="hand-title">Type these by hand</h2>
        <p className="muted">Refunds, and the few bills a file can’t carry, for the month you choose.</p>
        <FilterBar label="Choose the month" submitLabel="Show month" clearHref={month === thisMonth ? undefined : "/"}>
          <label className="filter-keep">
            Month
            <input type="month" name="month" defaultValue={month} max={thisMonth} />
          </label>
        </FilterBar>
        <DataTable
          caption={`To type into Tally by hand for ${monthName}`}
          exportName="Tally by hand"
          rows={byHand}
          rowKey={(row) => row.key}
          columns={[
            { header: "Bill", text: (row) => row.bill, cell: (row) => <Link href={`/bills/${row.orderId}`}>{row.bill}</Link> },
            { header: "Date", cell: (row) => day(row.at) },
            { header: "Why", cell: (row) => row.what },
            { header: "Amount", numeric: true, text: (row) => rupees(row.paise), cell: (row) => formatPrice(row.paise) },
          ]}
          empty={<p className="muted">Nothing to type by hand for {monthName}.</p>}
        />
        {providerBills && (
          <p className="notice">
            Providers gave bills in their own name in {monthName}. Those sales are theirs, so they aren’t in any
            file here. <a href={`/api/staff/export/provider-bills?month=${month}`}>Download them for the CA’s returns</a>.
          </p>
        )}
      </section>
    </section>
  );
}
