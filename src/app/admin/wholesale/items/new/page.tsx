import { PageHeading } from "@/components/page-heading";
import { ItemForm } from "@/components/wholesale/item-form";
import { Crumbs } from "@/components/wholesale/parts";
import { itemList } from "@/lib/wholesale/items";
import { requireWholesale } from "@/lib/wholesale/page";

export const metadata = { title: "Add a wholesale item", robots: { index: false } };

export default async function NewWholesaleItemPage() {
  const { owner } = await requireWholesale("wholesale:manage");
  const items = await itemList();
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Items & rates", "/admin/wholesale/items"]]} here="Add an item" />
      <PageHeading eyebrow="Run the store" title="Add an item" lead="Only the name is needed now. It can’t be billed until its GST rate is chosen." />
      <ItemForm owner={owner} categories={[...new Set(items.flatMap((item) => item.category ?? []))].sort()} />
    </section>
  );
}
