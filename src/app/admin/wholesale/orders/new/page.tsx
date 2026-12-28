import { PageHeading } from "@/components/page-heading";
import { NewOrder } from "@/components/wholesale/order-staff";
import { Crumbs } from "@/components/wholesale/parts";
import { toCounterShop } from "@/lib/wholesale/counter";
import { itemList } from "@/lib/wholesale/items";
import { requireWholesale } from "@/lib/wholesale/page";
import { shopList } from "@/lib/wholesale/shops";

export const metadata = { title: "Add a wholesale order", robots: { index: false } };

export default async function AddOrderPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  await requireWholesale();
  const { shop } = await searchParams;
  const [items, shops] = await Promise.all([itemList(), shopList()]);
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Orders", "/admin/wholesale/orders"]]} here="Add an order" />
      <PageHeading eyebrow="Run the store" title="Add an order" lead="For what a shop asks for on a call, on WhatsApp or on paper. It then goes the same way as an order from its phone." />
      <NewOrder items={items} shops={shops.filter((row) => row.status !== "declined").map(toCounterShop)} shopId={shop} />
    </section>
  );
}
