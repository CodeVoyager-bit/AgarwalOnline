import type { Metadata } from "next";
import { MyList } from "@/components/wholesale/my-list";
import { shopSettings } from "@/lib/settings/shop";
import { shopItems } from "@/lib/wholesale/shop-items";
import { requireBuyer } from "@/lib/wholesale/viewer";

export const metadata: Metadata = { title: "My list" };

export default async function WholesaleList() {
  const viewer = await requireBuyer("/order");
  const [items, settings] = await Promise.all([shopItems(viewer), shopSettings("wholesale")]);
  return (
    <section className="page-container">
      <h1>My list</h1>
      <MyList items={items} minimumPaise={Number(settings.minimum) || 0} />
    </section>
  );
}
