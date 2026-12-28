import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { ItemForm } from "@/components/wholesale/item-form";
import { Crumbs, TestMark } from "@/components/wholesale/parts";
import { formatPrice } from "@/lib/display";
import { deleteItemAction, itemAvailableAction, keepItemAction, raiseRatesAction } from "@/lib/wholesale/actions";
import { itemById, itemList, shopsWithRate } from "@/lib/wholesale/items";
import { requireWholesale } from "@/lib/wholesale/page";
import { marginOnMrp } from "@/lib/wholesale/rates";
import { isId } from "@/lib/wholesale/staff";
import { unitWords } from "@/lib/wholesale/words";

export const metadata = { title: "Wholesale item", robots: { index: false } };

export default async function WholesaleItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ raised?: string }> }) {
  const { owner } = await requireWholesale("wholesale:manage");
  const { id } = await params;
  const item = isId(id) ? await itemById(id, owner) : null;
  if (!item) notFound();
  const [items, shops, { raised }] = await Promise.all([itemList(), shopsWithRate(id), searchParams]);
  const [from, to] = /^\d+-\d+$/.test(raised ?? "") ? raised!.split("-").map(Number) : [0, 0];
  const rate = item.slabs[0]?.pricePaise;
  const margin = rate && item.mrpPaise ? marginOnMrp(rate, item.mrpPaise) : null;
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Items & rates", "/admin/wholesale/items"]]} here={item.name} />
      <PageHeading
        eyebrow="Run the store"
        title={item.name}
        lead={
          <>
            {unitWords(item.unit, item.unitNote)}
            {rate ? ` · ${formatPrice(rate)}` : " · no rate yet"}
            {margin ? ` · a shop earns ${margin.percent}% on MRP` : ""} <TestMark test={item.test} />
          </>
        }
      />
      {owner && to > from && shops.length > 0 && (
        <section className="panel wa-ask" aria-labelledby="raise-title">
          <h2 id="raise-title">
            The normal rate went from {formatPrice(from)} to {formatPrice(to)}
          </h2>
          <p>
            {shops.length} {shops.length === 1 ? "shop has" : "shops have"} their own rate for this, and it stays as it was. Raise {shops.length === 1 ? "it" : "them"} by the same percent?
          </p>
          <ActionForm action={raiseRatesAction} submit="Raise their rates too">
            <input type="hidden" name="itemId" value={id} />
            <input type="hidden" name="from" value={from} />
            <input type="hidden" name="to" value={to} />
          </ActionForm>
        </section>
      )}
      <ActionForm action={itemAvailableAction} submit={item.available ? "Mark “Not available now”" : "Mark as available again"} buttonClassName="secondary-button" className="wa-inline">
        <input type="hidden" name="itemId" value={id} />
        <input type="hidden" name="available" value={item.available ? "no" : "yes"} />
        <p className="muted">{item.available ? "Shops can order it." : "Shops see “Not available now”. You can still bill it."}</p>
      </ActionForm>
      <ItemForm item={item} owner={owner} categories={[...new Set(items.flatMap((other) => other.category ?? []))].sort()} />
      {shops.length > 0 && (
        <section className="panel" aria-labelledby="own-title">
          <h2 id="own-title">Shops with their own rate</h2>
          <ul className="wa-lines">
            {shops.map((shop) => (
              <li key={shop.id}>
                <Link href={`/admin/wholesale/shops/${shop.id}#rates`}>{shop.name}</Link>
                <strong>{formatPrice(shop.ratePaise)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      {owner && (
        <div className="wa-danger">
          {item.test && (
            <ActionForm action={keepItemAction} submit="Keep this item" buttonClassName="secondary-button" className="wa-inline">
              <input type="hidden" name="itemId" value={id} />
              <p className="muted">It is a test item, so clearing test data deletes it. Keep it to make it a real one.</p>
            </ActionForm>
          )}
          <ActionForm
            action={deleteItemAction}
            submit="Delete this item"
            buttonClassName="secondary-button danger-button"
            className="wa-inline"
            danger
            confirmMessage="It goes off the wholesale list, with shops’ own rates for it. Old bills keep it, and Agarwal Online isn’t touched. To stop selling it for a while, mark it “Not available now” instead."
          >
            <input type="hidden" name="itemId" value={id} />
          </ActionForm>
        </div>
      )}
    </section>
  );
}
