import { PageHeading } from "@/components/page-heading";
import { Crumbs } from "@/components/wholesale/parts";
import { ShopForm } from "@/components/wholesale/shop-form";
import { requireWholesale } from "@/lib/wholesale/page";

export const metadata = { title: "Add a wholesale shop", robots: { index: false } };

export default async function NewShopPage() {
  const { owner, manager } = await requireWholesale();
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={manager ? [["Shops & khata", "/admin/wholesale/shops"]] : [["New bill", "/admin/wholesale/bill"]]} here="Add a shop" />
      <PageHeading eyebrow="Run the store" title="Add a shop" lead="Its name is enough to start. Udhaar and special rates are given on its page." />
      <ShopForm owner={owner} />
    </section>
  );
}
