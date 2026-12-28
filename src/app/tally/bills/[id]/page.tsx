import Link from "next/link";
import { notFound } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { PageHeading } from "@/components/page-heading";
import { formatIst, formatPrice } from "@/lib/display";
import { requireTallyPage } from "@/lib/tally/host";
import { tallyBill } from "@/lib/tally/service";
export const metadata = { title: "Bill" };

/** One bill, with what it takes to type it into Tally: no phone number, address or purchase price. */
export default async function TallyBillPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTallyPage();
  const bill = await tallyBill((await params).id);
  if (!bill) notFound();
  return (
    <section className="page-container tally-narrow">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/bills">Website bills</Link>
        <span aria-hidden="true">/</span>
        <span>{bill.number}</span>
      </nav>
      <PageHeading title={`Bill ${bill.number}`} lead={`${formatIst(bill.at, { dateStyle: "medium" })} · ${bill.buyer}${bill.gstin ? ` · GSTIN ${bill.gstin}` : ""}`} />
      <DataTable
        caption={`Items on bill ${bill.number}`}
        exportName={`Bill ${bill.number}`}
        rows={bill.lines}
        rowKey={(line) => line.key}
        columns={[
          { header: "Item", text: (line) => line.name, cell: (line) => line.name },
          { header: "Name in Tally", cell: (line) => line.tallyName || "Not set" },
          { header: "HSN", cell: (line) => line.hsn ?? "Not set" },
          { header: "GST", cell: (line) => (line.rate == null ? "Not set" : `${line.rate}%`) },
          { header: "Quantity", numeric: true, text: (line) => line.quantity, cell: (line) => line.quantity },
          { header: "Before GST", numeric: true, text: (line) => line.paise / 100, cell: (line) => formatPrice(line.paise) },
        ]}
      />
      <dl className="tally-totals">
        {bill.totals.map(({ label, paise }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatPrice(paise)}</dd>
          </div>
        ))}
        <div className="tally-total">
          <dt>Total, paid {bill.paidBy}</dt>
          <dd>{formatPrice(bill.totalPaise)}</dd>
        </div>
      </dl>
    </section>
  );
}
