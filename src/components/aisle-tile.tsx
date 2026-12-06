import Image from "next/image";
import Link from "next/link";
import { AisleIcon } from "@/components/aisle-icon";
import { categoryImages } from "@/lib/catalog/images";

/** Uniform aisle tile: square art above, the shelf's name below. Home page and section pages. */
export function AisleTile({
  category,
  locale,
  eager = false,
  fallback,
  within,
}: {
  category: { slug: string; en: string; mr: string };
  locale: "en" | "mr";
  eager?: boolean;
  /** An aisle without a chosen photo shows its most popular product's. */
  fallback?: string;
  /** The section the tile sits under: the shelf opens with that section's rail. */
  within?: string;
}) {
  const photo = categoryImages[category.slug] ?? fallback;
  return (
    <Link
      href={`/catalog?${new URLSearchParams({ category: category.slug, ...(within ? { in: within } : {}) })}`}
      className={`aisle-tile ${photo ? "photo" : "quiet"}`}
    >
      <span className="aisle-art">
        {photo ? (
          <Image
            src={photo}
            alt=""
            fill
            sizes="(max-width: 760px) 25vw, (max-width: 1100px) 25vw, 200px"
            loading={eager ? "eager" : "lazy"}
          />
        ) : (
          <AisleIcon slug={category.slug} />
        )}
      </span>
      <span className="aisle-label">
        <strong>{category[locale]}</strong>
      </span>
    </Link>
  );
}
