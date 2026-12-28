import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShopItems } from "@/components/wholesale/shop-items";
import { shopItems } from "@/lib/wholesale/shop-items";
import { wholesalePage } from "@/lib/wholesale/viewer";

export const metadata: Metadata = { title: "Items" };

export default async function WholesaleItems() {
  const viewer = await wholesalePage("/items");
  if (!viewer.user) redirect("/login?then=/items");
  if (!viewer.buys && !viewer.staff) redirect("/");
  const items = await shopItems(viewer);
  return (
    <section className="page-container">
      <h1>Items</h1>
      <p className="muted">{viewer.buys ? "Your rates, with GST in them." : "Normal rates, with GST in them. A shop sees its own."}</p>
      {items.length ? <ShopItems items={items} canOrder={viewer.buys} /> : <p>Nothing is listed yet. {viewer.buys && "Write what you need on your list and we’ll answer."}</p>}
    </section>
  );
}
