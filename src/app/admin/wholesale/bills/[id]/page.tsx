import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { PrintBill } from "@/components/wholesale/print-bill";
import { formatIst, formatPrice } from "@/lib/display";
import { cancelBillAction, clearWrongAction, makeReturnAction, markWrongAction, resetBillLinkAction } from "@/lib/wholesale/actions";
import { billById, billLinkCode, leftToReturn, returnsOf } from "@/lib/wholesale/bills";
import { requireWholesale } from "@/lib/wholesale/page";
import { balanceWords, paperText, paymentWords } from "@/lib/wholesale/paper";
import { linkTo } from "@/lib/wholesale/paper-request";
import { lineAmount } from "@/lib/wholesale/totals";
import { countWords, PAY_WAYS } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale bill", robots: { index: false } };

export default async function WholesaleBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { owner } = await requireWholesale();
  const { id } = await params;
  const bill = await billById(id);
  if (!bill) notFound();
  const isBill = bill.kind === "bill";
  const [returns, left, code] = await Promise.all([isBill ? returnsOf(id) : [], isBill ? leftToReturn(bill) : ({} as Record<string, number>), bill.cancelled ? null : billLinkCode(id)]);
  const balance = balanceWords(bill);
  const back = bill.lines.filter((line) => left[line.id] > 0);
  return (
    <section className="page-container">
      <Crumbs trail={[["Bills", "/admin/wholesale/bills"]]} here={bill.number} />
      <PageHeading
        eyebrow={isBill ? "Wholesale bill" : "Goods returned"}
        title={bill.number}
        lead={
          <>
            {bill.shopId ? <Link href={`/admin/wholesale/shops/${bill.shopId}`}>{bill.buyer.name}</Link> : (bill.buyer.name ?? "Walk-in")} · {formatIst(bill.createdAt)} · {bill.byName} <TestMark test={bill.test} />
          </>
        }
      />
      {bill.cancelled && (
        <p className="error-message">
          Cancelled on {formatIst(bill.cancelled.at)}: {bill.cancelled.reason}. It counts for nothing, and its number is never used again.
        </p>
      )}
      {bill.wrong && !bill.cancelled && (
        <p className="notice">
          Marked wrong: “{bill.wrong.reason}”. It waits for an owner to cancel it.{" "}
          <Link href={`/admin/wholesale/bill?from=${id}`}>Make the right one</Link>
        </p>
      )}
      {bill.returnOf && (
        <p>
          Goods from bill <Link href={`/admin/wholesale/bills/${bill.returnOf}`}>{bill.returnOfNumber}</Link>.
        </p>
      )}
      <PrintBill id={id} text={code ? `${paperText(bill)} ${linkTo(code)}` : undefined} phone={bill.buyer.phone} />
      <div className="wa-two">
        <section className="panel" aria-label="What is on it">
          <ul className="wa-lines">
            {bill.lines.map((line) => (
              <li key={line.id}>
                <span>
                  <strong>{line.name}</strong>
                  <small>
                    {countWords(line.quantity, line.unit)} × {formatPrice(line.ratePaise)} · GST {line.gstRatePercent}%
                    {line.typed ? " · typed in by hand" : line.normalPaise && line.normalPaise !== line.ratePaise ? ` · normal ${formatPrice(line.normalPaise)}` : ""}
                    {isBill && left[line.id] < line.quantity ? ` · ${line.quantity - left[line.id]} came back` : ""}
                  </small>
                </span>
                <strong className="tnum">{formatPrice(lineAmount(line))}</strong>
              </li>
            ))}
          </ul>
          <dl className="wa-sums">
            {bill.lessPaise > 0 && (
              <div>
                <dt>Less</dt>
                <dd>− {formatPrice(bill.lessPaise)}</dd>
              </div>
            )}
            {bill.roundPaise !== 0 && (
              <div>
                <dt>Round off</dt>
                <dd>
                  {bill.roundPaise < 0 ? "− " : "+ "}₹{(Math.abs(bill.roundPaise) / 100).toFixed(2)}
                </dd>
              </div>
            )}
            <div className="is-total">
              <dt>Total</dt>
              <dd>{formatPrice(bill.totalPaise)}</dd>
            </div>
          </dl>
          <p>{paymentWords(bill)}</p>
          {balance && <p className="muted">{balance}</p>}
          {bill.note && <p className="muted">Note: {bill.note}</p>}
          {bill.orderId && (
            <p>
              <Link href={`/admin/wholesale/orders/${bill.orderId}`}>The order it was made from</Link>
            </p>
          )}
        </section>
        <div className="wa-side">
          {returns.length > 0 && (
            <section className="panel" aria-labelledby="returns-title">
              <h2 id="returns-title">Returns</h2>
              <ul className="wa-lines">
                {returns.map((paper) => (
                  <li key={paper.id}>
                    <span>
                      <Link href={`/admin/wholesale/bills/${paper.id}`}>
                        <strong>{paper.number}</strong>
                      </Link>
                      <small>
                        {formatIst(paper.createdAt)}
                        {paper.cancelled ? " · cancelled" : ""}
                      </small>
                    </span>
                    <strong className="tnum">{formatPrice(paper.totalPaise)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {isBill && !bill.cancelled && back.length > 0 && (
            <details className="panel">
              <summary>Goods came back</summary>
              <ActionForm action={makeReturnAction} submit="Save return" confirmMessage="This makes a credit note against the bill. It can’t be edited later.">
                <input type="hidden" name="billId" value={id} />
                <input type="hidden" name="requestId" value={randomUUID()} />
                <ul className="wa-lines">
                  {back.map((line) => (
                    <li key={line.id}>
                      <label className="wa-back">
                        <span>
                          {line.name}
                          <small>
                            up to {left[line.id]}, at {formatPrice(line.ratePaise)}
                          </small>
                        </span>
                        <input name={`back-${line.id}`} inputMode="numeric" pattern="[0-9]{0,5}" title="How many came back" placeholder="0" maxLength={5} autoComplete="off" />
                      </label>
                    </li>
                  ))}
                </ul>
                <label>
                  How is it given back?
                  <select name="back" defaultValue={bill.shopId ? "khata" : "cash"}>
                    {bill.shopId && <option value="khata">Off the shop’s khata</option>}
                    {PAY_WAYS.map((way) => (
                      <option key={way.value} value={way.value}>
                        {way.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Note
                  <input name="note" maxLength={200} autoComplete="off" />
                </label>
              </ActionForm>
            </details>
          )}
          {!bill.cancelled && (
            <details className="panel" open={Boolean(owner && bill.wrong)}>
              <summary>{owner ? (isBill ? "Cancel this bill" : "Cancel this return") : isBill ? "Wrong bill?" : "Wrong return?"}</summary>
              {owner ? (
                <>
                  <p className="muted">A bill is never edited. Cancel it, then make the right one. The khata is put right by itself; money already taken has to be given back by hand.</p>
                  <ActionForm action={cancelBillAction} submit={isBill ? "Cancel bill" : "Cancel return"} buttonClassName="primary-button danger-button" danger confirmMessage={`${bill.number}, ${formatPrice(bill.totalPaise)}, will count for nothing. Its number is never used again.`}>
                    <input type="hidden" name="billId" value={id} />
                    <label>
                      What is wrong?
                      <input name="reason" defaultValue={bill.wrong?.reason} required minLength={3} maxLength={200} autoComplete="off" />
                    </label>
                  </ActionForm>
                  {bill.wrong && (
                    <ActionForm action={clearWrongAction} submit="It was right after all" buttonClassName="secondary-button">
                      <input type="hidden" name="billId" value={id} />
                    </ActionForm>
                  )}
                </>
              ) : bill.wrong ? (
                <p className="muted">Marked. An owner will look at it.</p>
              ) : (
                <ActionForm action={markWrongAction} submit="Mark as wrong">
                  <input type="hidden" name="billId" value={id} />
                  <label>
                    What is wrong?
                    <input name="reason" required minLength={3} maxLength={200} autoComplete="off" placeholder="Wrong shop" />
                  </label>
                  <p className="muted">It stays in the day’s total until an owner cancels it. You can make the right bill at once.</p>
                </ActionForm>
              )}
            </details>
          )}
          {owner && !bill.cancelled && (
            <details className="panel">
              <summary>Sent the link to the wrong person?</summary>
              <ActionForm action={resetBillLinkAction} submit="Turn the old link off" buttonClassName="secondary-button">
                <input type="hidden" name="billId" value={id} />
                <p className="muted">Whoever has the old link can’t open the bill any more. A new one is made for you to send.</p>
              </ActionForm>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
