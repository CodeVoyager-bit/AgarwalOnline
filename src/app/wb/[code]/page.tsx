import { notFound } from "next/navigation";
import { ReceiptText } from "lucide-react";
import { SharedBillActions } from "@/components/bill-actions";
import { PageHeading } from "@/components/page-heading";
import { formatIst, formatPrice } from "@/lib/display";
import { billByLink } from "@/lib/wholesale/bills";
import { balanceWords, paperFileName } from "@/lib/wholesale/paper";

export const metadata = { title: "Your bill", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** One wholesale bill, for whoever staff sent its link to on WhatsApp. It opens nothing else: not the khata, not the rates. */
export default async function WholesaleBillLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const bill = await billByLink(code);
  if (!bill || bill.cancelled) notFound();
  const balance = balanceWords(bill);
  return (
    <section className="page-container shared-bills">
      <PageHeading
        eyebrow={bill.test ? "Test, not a bill" : bill.seller.legalName}
        title={bill.kind === "bill" ? "Your bill" : "Goods returned"}
        lead={`${formatPrice(bill.totalPaise)} · ${formatIst(bill.createdAt, { dateStyle: "medium" })}`}
      />
      <ul className="order-bills">
        <li>
          <span className="order-bill-head">
            <ReceiptText size={18} aria-hidden="true" />
            <span>
              <strong>{bill.buyer.name ?? "Cash sale"}</strong>
              <small>{bill.number}</small>
            </span>
          </span>
          <SharedBillActions pdfUrl={`/api/wholesale/bills/${bill.id}/pdf?code=${code}`} viewUrl={`/api/wholesale/bills/${bill.id}?code=${code}`} fileName={paperFileName(bill)} />
        </li>
      </ul>
      {balance && <p className="muted">{balance}</p>}
    </section>
  );
}
