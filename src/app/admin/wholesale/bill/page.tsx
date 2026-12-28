import Link from "next/link";
import { PageHeading } from "@/components/page-heading";
import { Counter } from "@/components/wholesale/counter";
import { shopSettings } from "@/lib/settings/shop";
import { billById } from "@/lib/wholesale/bills";
import { toCounterShop, type CounterDraft, type CounterLine } from "@/lib/wholesale/counter";
import { itemList } from "@/lib/wholesale/items";
import { orderById, standing } from "@/lib/wholesale/orders";
import { requireWholesale } from "@/lib/wholesale/page";
import { shopById, shopList } from "@/lib/wholesale/shops";

export const metadata = { title: "New wholesale bill", robots: { index: false } };

/** What the page opens with: an agreed order, a bill made wrong, or a shop. Its request number is made in the browser. */
async function startFrom({ order: orderId, from, shop: shopId }: { order?: string; from?: string; shop?: string }): Promise<Partial<CounterDraft> | null> {
  const line = (id: string, facts: { itemId?: string; name: string; unit: CounterLine["unit"]; quantity: number; ratePaise?: number }, gst = ""): CounterLine => ({
    key: id,
    itemId: facts.itemId,
    name: facts.name,
    unit: facts.unit,
    quantity: String(facts.quantity),
    rate: facts.ratePaise ? String(facts.ratePaise / 100) : null,
    gst,
    keep: false,
  });
  if (orderId) {
    const order = await orderById(orderId);
    return order?.status === "agreed" ? { source: `order:${order.id}:${order.turn}`, orderId: order.id, shopId: order.shopId, lines: standing(order).map((row) => line(row.id, row)) } : null;
  }
  if (from) {
    const bill = await billById(from);
    return bill?.kind === "bill"
      ? {
          source: `bill:${bill.id}`,
          shopId: bill.shopId ?? null,
          buyer: bill.shopId ? undefined : { name: bill.buyer.name ?? "", phone: bill.buyer.phone ?? "", address: bill.buyer.address ?? "", gstin: bill.buyer.gstin ?? "" },
          lines: bill.lines.map((row) => line(row.id, row, String(row.gstRatePercent))),
          less: bill.lessPaise ? String(bill.lessPaise / 100) : "",
          sent: bill.sent,
          note: bill.note ?? "",
        }
      : null;
  }
  const shop = shopId ? await shopById(shopId) : null;
  return shop ? { source: `shop:${shop.id}`, shopId: shop.id } : null;
}

export default async function NewBillPage({ searchParams }: { searchParams: Promise<{ order?: string; from?: string; shop?: string }> }) {
  const { mode, owner, manager } = await requireWholesale();
  const params = await searchParams;
  const [start, items, shops, { limitPercent }] = await Promise.all([startFrom(params), itemList({ limits: true }), shopList(), shopSettings("wholesale", true)]);
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="New wholesale bill"
        lead={params.order && !start ? "That order is already billed, or the shop hasn’t agreed to it yet." : "For shops at their own rate, and for walk-ins. Rates include GST."}
        aside={
          <Link className="secondary-button" href="/admin/wholesale/bills">
            Bills & day’s total
          </Link>
        }
      />
      <Counter
        start={start && Object.fromEntries(Object.entries(start).filter(([, value]) => value !== undefined))}
        data={{
          items,
          shops: shops
            .filter((shop) => shop.status !== "declined")
            .map(toCounterShop),
          limitPercent: Number(limitPercent),
          owner,
          manager,
          test: mode === "testing",
        }}
      />
    </section>
  );
}
