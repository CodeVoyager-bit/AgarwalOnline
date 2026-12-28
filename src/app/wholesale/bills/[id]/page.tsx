import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedBillActions } from "@/components/bill-actions";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { formatIst, formatPrice } from "@/lib/display";
import { billById } from "@/lib/wholesale/bills";
import { balanceWords, paperFileName, paymentWords } from "@/lib/wholesale/paper";
import { requireBuyer } from "@/lib/wholesale/viewer";
import { countWords } from "@/lib/wholesale/words";
import { isId } from "@/lib/wholesale/staff";

export const metadata: Metadata = { title: "Bill" };

export default async function WholesaleBill({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { shop } = await requireBuyer(`/bills/${id}`);
  const bill = isId(id) ? await billById(id) : null;
  if (!bill || bill.shopId !== shop.id) notFound();
  const balance = bill.cancelled ? null : balanceWords(bill);
  return (
    <section className="page-container ws-orders">
      <Crumbs trail={[["Khata", "/khata"]]} here={bill.number} />
      <h1>
        {bill.kind === "bill" ? "Bill" : "Goods returned"} {bill.number} <TestMark test={bill.test} />
      </h1>
      <p className="muted">{formatIst(bill.createdAt, { dateStyle: "medium", timeStyle: "short" })}</p>
      {bill.cancelled && <p className="notice">This bill was cancelled. You owe nothing for it.</p>}
      <SharedBillActions pdfUrl={`/api/wholesale/bills/${bill.id}/pdf`} viewUrl={`/api/wholesale/bills/${bill.id}`} fileName={paperFileName(bill)} />
      <ul className="ws-order-lines">
        {bill.lines.map((line) => (
          <li key={line.id}>
            <span>
              {line.name}
              <small>
                {countWords(line.quantity, line.unit)} × {formatPrice(line.ratePaise)}
              </small>
            </span>
            <strong>{formatPrice(line.ratePaise * line.quantity)}</strong>
          </li>
        ))}
      </ul>
      <p className="ws-sum">
        <span>Total, with GST</span>
        <strong>{formatPrice(bill.totalPaise)}</strong>
      </p>
      <p>{paymentWords(bill)}</p>
      {balance && <p className="muted">{balance}</p>}
    </section>
  );
}
