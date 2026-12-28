import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
import { rowsShown, ShowMore } from "@/components/show-more";
import { StatTiles } from "@/components/stat-tiles";
import { StatusPill } from "@/components/status-pill";
import { TestMark } from "@/components/wholesale/parts";
import { formatIst, formatPrice } from "@/lib/display";
import { clearTestAction, keepItemAction } from "@/lib/wholesale/actions";
import { billList, billsThatWaited, dayTotal, today, waitingForCancel, type Bill } from "@/lib/wholesale/bills";
import { CLEAR_WORD } from "@/lib/wholesale/clear";
import { paymentWords } from "@/lib/wholesale/paper";
import { requireWholesale } from "@/lib/wholesale/page";
import { testCounts } from "@/lib/wholesale/switches";
import { paidSum } from "@/lib/wholesale/totals";
import { countWords, PAY_WAYS } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale bills & day’s total", robots: { index: false } };

const SHOW = { udhaar: "With udhaar", returns: "Returns", wrong: "Marked wrong", cancelled: "Cancelled" } as const;
const KINDS = { items: ["item", "items"], bills: ["bill or return", "bills and returns"], khata: ["khata entry", "khata entries"], orders: ["order", "orders"], invitations: ["invitation", "invitations"], rates: ["shop’s own rate", "shops’ own rates"] } as Record<string, [string, string]>;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = { day: "numeric", month: "short", year: "numeric" } as const;
const TIME = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" } as const;

const stateOf = (bill: Bill) => (bill.cancelled ? "Cancelled" : bill.wrong ? "Marked wrong" : bill.kind === "return" ? "Return" : bill.udhaarPaise ? "Udhaar" : "Paid");
const nameOf = (bill: Bill) => bill.buyer.name ?? "Walk-in";

export default async function WholesaleBillsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; q?: string; only?: string; show?: string }> }) {
  const { owner, mode } = await requireWholesale();
  const params = await searchParams;
  const now = today();
  const from = DAY_RE.test(params.from ?? "") ? params.from! : now;
  const to = DAY_RE.test(params.to ?? "") && params.to! >= from ? params.to! : from > now ? from : now;
  const only = params.only && params.only in SHOW ? (params.only as keyof typeof SHOW) : undefined;
  const [bills, total, wrong, waited, counts] = await Promise.all([
    billList({ from, to, q: params.q, show: only }),
    dayTotal(from, to),
    owner ? waitingForCancel() : [],
    owner ? billsThatWaited() : 0,
    owner ? testCounts() : null,
  ]);
  const page = bills.slice(0, rowsShown(params.show));
  const oneDay = from === to;
  const when = oneDay ? (from === now ? "Today" : formatIst(new Date(`${from}T12:00:00+05:30`), DAY)) : `${formatIst(new Date(`${from}T12:00:00+05:30`), DAY)} to ${formatIst(new Date(`${to}T12:00:00+05:30`), DAY)}`;
  const filtered = Boolean(params.q || only || params.from || params.to);
  const tests = counts ? Object.entries(counts).filter(([, count]) => count > 0) : [];
  const testTotal = tests.reduce((sum, [, count]) => sum + count, 0);
  // what the owner looks over: every rate below the normal one, and every item typed in by hand
  const low = owner
    ? bills
        .filter((bill) => bill.kind === "bill" && !bill.cancelled)
        .flatMap((bill) => bill.lines.filter((line) => line.typed || (line.normalPaise && line.ratePaise < line.normalPaise)).map((line) => ({ bill, line })))
    : [];
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Wholesale bills & day’s total"
        lead="Every wholesale bill and return, and the money that came in. Kept apart from Agarwal Online’s sales."
        aside={
          <Link className="primary-button" href="/admin/wholesale/bill">
            New bill
          </Link>
        }
      />
      {wrong.length > 0 && (
        <section className="panel wa-ask" aria-labelledby="wrong-title">
          <h2 id="wrong-title">{wrong.length === 1 ? "A bill was marked wrong" : `${wrong.length} bills were marked wrong`}</h2>
          <ul className="wa-lines">
            {wrong.map((bill) => (
              <li key={bill.id}>
                <span>
                  <Link href={`/admin/wholesale/bills/${bill.id}`}>
                    <strong>{bill.number}</strong>
                  </Link>{" "}
                  {nameOf(bill)}, {formatPrice(bill.totalPaise)}
                  <small>
                    “{bill.wrong!.reason}” · billed by {bill.byName ?? "staff"}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <FilterBar label="Find wholesale bills" submitLabel="Find" clearHref={filtered ? "/admin/wholesale/bills" : undefined}>
        <label>
          Bill, shop, mobile or who billed
          <input name="q" defaultValue={params.q} maxLength={80} placeholder="W/26-27/00012" />
        </label>
        <label>
          From
          <input type="date" name="from" defaultValue={from} max={now} />
        </label>
        <label>
          To
          <input type="date" name="to" defaultValue={to} max={now} />
        </label>
        <label>
          Show
          <select name="only" defaultValue={only ?? ""}>
            <option value="">Everything</option>
            {Object.entries(SHOW).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>

      <section className="panel wa-day" aria-labelledby="day-title">
        <h2 id="day-title">{when}</h2>
        <StatTiles
          items={[
            { label: "Sales", value: formatPrice(total.salesPaise), note: `${total.bills} ${total.bills === 1 ? "bill" : "bills"}` },
            { label: "Money in", value: formatPrice(total.takenPaise), note: total.laterPaise ? `${formatPrice(total.laterPaise)} of it on khatas` : undefined },
            ...PAY_WAYS.map((way) => ({ label: way.label, value: formatPrice(total.ways[way.value]) })),
            { label: "Given on udhaar", value: formatPrice(total.udhaarPaise) },
            ...(total.returnsPaise ? [{ label: "Returns", value: formatPrice(total.returnsPaise) }] : []),
          ]}
        />
        {total.wrongPaise > 0 && <p className="muted">{formatPrice(total.wrongPaise)} of this is on bills marked wrong. It counts until an owner cancels them.</p>}
        {total.people.length > 1 && (
          <DataTable
            bare
            exportName={false}
            caption="Sales by who billed"
            rows={total.people}
            rowKey={(person) => person.name}
            columns={[
              { header: "Billed by", cell: (person) => person.name },
              { header: "Bills", numeric: true, cell: (person) => person.bills },
              { header: "Sales", numeric: true, cell: (person) => formatPrice(person.salesPaise) },
              { header: "Money taken", numeric: true, cell: (person) => formatPrice(person.takenPaise) },
            ]}
          />
        )}
        {waited > 0 && (
          <p className="muted">
            {waited} {waited === 1 ? "bill" : "bills"} this month had to wait for the internet. If it happens often, billing without internet is worth adding.
          </p>
        )}
      </section>

      <p className="results-line" role="status">
        <span>
          <strong>{bills.length}</strong> {bills.length === 1 ? "bill or return" : "bills and returns"}
        </span>
      </p>
      <DataTable
        caption="Wholesale bills and returns"
        exportName={`Wholesale bills ${from}${oneDay ? "" : ` to ${to}`}`}
        rows={page}
        exportRows={bills}
        rowKey={(bill) => bill.id}
        columns={[
          {
            header: "Bill",
            text: (bill) => bill.number,
            cell: (bill) => (
              <>
                <Link href={`/admin/wholesale/bills/${bill.id}`}>
                  <strong>{bill.number}</strong>
                </Link>{" "}
                {/* the number already says TEST */}
                <small>{nameOf(bill)}</small>
              </>
            ),
          },
          { header: "Buyer", phone: "hide", cell: (bill) => bill.buyer.gstin ?? "–", text: (bill) => nameOf(bill) },
          { header: "Total", numeric: true, text: (bill) => (bill.kind === "bill" ? 1 : -1) * (bill.totalPaise / 100), cell: (bill) => `${bill.kind === "return" ? "− " : ""}${formatPrice(bill.totalPaise)}` },
          { header: "Paid", phone: "hide", text: (bill) => paidSum(bill.paid) / 100, cell: (bill) => paymentWords(bill) },
          { header: "Udhaar", phone: "hide", numeric: true, text: (bill) => bill.udhaarPaise / 100, cell: (bill) => (bill.udhaarPaise ? formatPrice(bill.udhaarPaise) : "–") },
          { header: "When", text: (bill) => formatIst(bill.createdAt), cell: (bill) => <>{formatIst(bill.createdAt, TIME)}<small className="wa-sub">{bill.byName}</small></> },
          {
            header: "State",
            text: stateOf,
            cell: (bill) => <StatusPill value={bill.cancelled ? "cancelled" : bill.wrong ? "pending" : bill.udhaarPaise ? "unpaid" : "paid"}>{stateOf(bill)}</StatusPill>,
          },
        ]}
        empty={
          <EmptyState
            icon={ReceiptText}
            title={filtered ? "No bill matches" : "No bills yet today"}
            body={filtered ? "Try other days or another name." : "Bills you make under New bill show up here."}
          />
        }
      />
      <ShowMore path="/admin/wholesale/bills" params={params} shown={page.length} total={bills.length} />

      {low.length > 0 && (
        <details className="panel wa-low">
          <summary>
            {low.length} {low.length === 1 ? "line" : "lines"} under the normal rate, or typed in by hand
          </summary>
          <DataTable
            bare
            caption="Rates under normal and items typed in by hand"
            exportName="Wholesale rates to look at"
            rows={low}
            rowKey={({ line }) => line.id}
            columns={[
              {
                header: "Item",
                text: ({ line }) => line.name,
                cell: ({ line }) => (
                  <>
                    <strong>{line.name}</strong>
                    <small className="wa-sub">{countWords(line.quantity, line.unit)}</small>
                  </>
                ),
              },
              { header: "Given", numeric: true, text: ({ line }) => line.ratePaise / 100, cell: ({ line }) => formatPrice(line.ratePaise) },
              { header: "Normal", numeric: true, text: ({ line }) => (line.normalPaise ?? 0) / 100, cell: ({ line }) => (line.typed ? "Typed in" : formatPrice(line.normalPaise!)) },
              { header: "To", text: ({ bill }) => nameOf(bill), cell: ({ bill }) => nameOf(bill) },
              { header: "By", text: ({ bill }) => bill.byName ?? "", cell: ({ bill }) => bill.byName ?? "Staff" },
              { header: "Bill", text: ({ bill }) => bill.number, cell: ({ bill }) => <Link href={`/admin/wholesale/bills/${bill.id}`}>{bill.number}</Link> },
            ]}
          />
        </details>
      )}

      {owner && (testTotal > 0 || mode === "testing") && (
        <section className="panel wa-danger" id="test-data" aria-labelledby="test-title">
          <h2 id="test-title">
            Test data <TestMark test />
          </h2>
          {testTotal ? (
            <>
              <p>
                {tests.map(([kind, count]) => `${count} ${KINDS[kind]?.[count === 1 ? 0 : 1] ?? kind}`).join(", ")}. Clearing deletes these and nothing else: shops, settings, real bills and everything in Agarwal Online stay. It can’t be undone.
              </p>
              {counts!.items > 0 && (
                <ActionForm action={keepItemAction} submit={`Keep all ${counts!.items} items`} buttonClassName="secondary-button" confirmMessage="They become real items and stay when the test data is cleared.">
                  <p className="muted">Did you set the right rates while testing? Keep the items first. You can also keep single ones on their own page.</p>
                </ActionForm>
              )}
              <ActionForm action={clearTestAction} submit="Clear test data" buttonClassName="primary-button danger-button" danger confirmMessage={`This deletes ${testTotal} test records for good.`}>
                <input type="hidden" name="total" value={testTotal} />
                <label>
                  Type {CLEAR_WORD} to confirm
                  <input name="word" autoComplete="off" autoCapitalize="characters" required maxLength={10} />
                </label>
              </ActionForm>
            </>
          ) : (
            <p className="muted">Nothing yet. Test items, orders and bills are counted here, with a button to clear them.</p>
          )}
        </section>
      )}
    </section>
  );
}
