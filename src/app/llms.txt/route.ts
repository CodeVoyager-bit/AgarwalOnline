import { catalog, catalogSections } from "@/lib/catalog/queries";
import { shelvesOf } from "@/lib/catalog/browse";
import { deliveryRules } from "@/lib/commerce/service";
import { liveAreaFees, liveAreaNames } from "@/lib/commerce/areas";
import { homeFaq } from "@/lib/home-faq";
import { paymentsEnabled } from "@/lib/payments/provider";
import { doorUpi } from "@/lib/settings/shop";
import { taxProfile } from "@/lib/tax/profile";
import { getEnv } from "@/lib/env";
import { llmsText } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** The shop for AI assistants, in Markdown (see llmsText). The CDN keeps a copy for an hour. */
export async function GET() {
  const [products, sections, rules, areas, fees, shop] = await Promise.all([
    catalog(),
    catalogSections(),
    deliveryRules(),
    liveAreaNames(),
    liveAreaFees(),
    taxProfile(),
  ]);
  const upi = await doorUpi();
  const cutoff = `${rules.cutoffHour % 12 || 12} ${rules.cutoffHour >= 12 ? "PM" : "AM"}`;
  const faq = homeFaq("en", { areas, feesPaise: fees, cutoff, freeFromPaise: rules.freeThresholdPaise, online: paymentsEnabled(), upi: Boolean(upi) });
  const listed = sections
    .filter((section) => section.slug)
    .map((section) => {
      const shelves = new Set(section.shelves.map((shelf) => shelf.slug));
      const count = products.filter((product) => shelvesOf(product).some((shelf) => shelves.has(shelf))).length;
      return { slug: section.slug, name: section.en, shelves: section.shelves.map((shelf) => shelf.en), count };
    })
    .filter((section) => section.count);
  return new Response(llmsText(getEnv().APP_ORIGIN, shop, areas, listed, faq), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
