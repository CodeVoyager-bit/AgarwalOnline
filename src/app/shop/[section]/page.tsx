import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { catalog, catalogSections, shelfPhotos } from "@/lib/catalog/queries";
import { shelvesOf } from "@/lib/catalog/browse";
import { AisleTile } from "@/components/aisle-tile";
import { ProductCard } from "@/components/product-card";
import { PageHeading } from "@/components/page-heading";
import { currentLocale } from "@/lib/i18n";
import { getEnv } from "@/lib/env";
import { aisleDescription, aisleSummary, jsonLd, sectionJsonLd, sectionTitle } from "@/lib/seo";
export const dynamic = "force-dynamic";

/**
 * A section's own page (Stationery, Gifts and party, Toys and games…): what someone searching "stationery
 * shop Nagothane" should land on. Shopping itself happens in the catalogue; this lists the section's
 * shelves and its popular products, and links into both. Only sections with something on sale exist.
 */
async function sectionWithProducts(slug: string) {
  const section = (await catalogSections()).find((item) => item.slug && item.slug === slug);
  if (!section) return null;
  const shelves = new Set(section.shelves.map((shelf) => shelf.slug));
  const products = (await catalog()).filter((product) => shelvesOf(product).some((shelf) => shelves.has(shelf)));
  return { section, products };
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }): Promise<Metadata> {
  const found = await sectionWithProducts((await params).section);
  if (!found) return { title: "Section not found" };
  const { section, products } = found;
  return {
    title: sectionTitle(section.en, section.shelves.map((shelf) => shelf.en)),
    description: aisleDescription(section.en, products),
    alternates: { canonical: `/shop/${section.slug}` },
  };
}

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const [found, locale, photos] = await Promise.all([sectionWithProducts((await params).section), currentLocale(), shelfPhotos()]);
  if (!found) notFound();
  const { section, products } = found;
  const { brands, range } = aisleSummary(products);
  const name = section[locale];
  // bestsellers first, then the catalogue's own order (aisle, then name)
  const popular = [...products.filter((p) => p.bestseller), ...products.filter((p) => !p.bestseller)].slice(0, 10);
  const first = `/catalog?${new URLSearchParams({ category: section.shelves[0].slug, in: section.slug })}`;
  const lead = [
    `${products.length} ${products.length === 1 ? "product" : "products"}`,
    brands.length ? `from ${brands.slice(0, 4).join(", ")}${brands.length > 4 ? " and more" : ""}` : "",
    range ? `at ${range}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section className="page-container section-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(sectionJsonLd(getEnv().APP_ORIGIN, { slug: section.slug, name: section.en })) }}
      />
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/catalog">All products</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">{name}</span>
      </nav>
      <PageHeading
        eyebrow="Agarwal General Store · Nagothane"
        title={`${name} in Nagothane`}
        lead={`${lead}. Order online for same-day home delivery from our shop in Bazar Peth, and pay cash at the door.`}
      />
      <div className="aisles section-shelves">
        {section.shelves.map((shelf, place) => (
          <AisleTile key={shelf.slug} category={shelf} locale={locale} eager={place < 4} fallback={photos.get(shelf.slug)} within={section.slug} />
        ))}
      </div>
      {popular.length > 0 && (
        <section className="section" aria-labelledby="popular-title">
          <div className="section-heading">
            <div>
              <h2 id="popular-title">Popular in {name}</h2>
            </div>
            <Link href={first}>
              See all ({products.length}) <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="product-grid">
            {popular.map((product, place) => (
              <ProductCard key={product.id} product={product} locale={locale} eager={place < 2} />
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
