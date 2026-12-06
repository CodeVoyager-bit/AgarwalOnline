import type { CatalogItem } from "./catalog/queries";
import type { TaxProfile } from "./tax/gst";
import { formatPrice } from "./display";

const STORE = "Agarwal Online";

/** schema.org data as a script body; `<` escaped so a product name can never close the script tag. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** A product and its breadcrumb, as Google reads them for rich results. Uploaded photos are site-relative. */
export function productJsonLd(
  p: CatalogItem,
  origin: string,
  categoryName: string,
  photos: string[],
  section?: { slug: string; name: string },
) {
  const url = `${origin}/products/${p.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: p.name.en,
      description: p.description.en,
      url,
      category: categoryName,
      ...(p.brand ? { brand: { "@type": "Brand", name: p.brand } } : {}),
      ...(photos.length ? { image: photos.map((src) => new URL(src, origin).href) } : {}),
      // verified-purchase reviews only; nothing is shown until there is one
      ...(p.reviewCount
        ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.rating, reviewCount: p.reviewCount } }
        : {}),
      offers: p.variants.map((v) => ({
        "@type": "Offer",
        name: v.label,
        ...(v.sku ? { sku: v.sku } : {}),
        url,
        priceCurrency: "INR",
        price: (v.pricePaise / 100).toFixed(2),
        availability: `https://schema.org/${v.available > 0 ? "InStock" : "OutOfStock"}`,
        itemCondition: "https://schema.org/NewCondition",
        seller: { "@type": "Organization", name: STORE },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { name: "All products", item: `${origin}/catalog` },
        ...(section ? [{ name: section.name, item: `${origin}/shop/${section.slug}` }] : []),
        { name: categoryName, item: `${origin}/catalog?category=${p.categorySlug}` },
        { name: p.name.en, item: url },
      ].map((crumb, i) => ({ "@type": "ListItem", position: i + 1, ...crumb })),
    },
  ] as const;
}

/** The shop itself, from the details the owner saved. No hours or map pin: the site doesn't store them. */
export function storeJsonLd(
  profile: Pick<TaxProfile, "legalName" | "address" | "phone" | "email">,
  areas: string[],
  origin: string,
) {
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    name: profile.legalName,
    // the shop's name on Google Maps and the spellings people type (JustDial has "Agrawal"), so Google
    // ties the website to the Maps listing; the same spellings are written on the home page
    alternateName: [
      "Agarwal General Store",
      "Agarwal General Stores",
      "Agarwal Store",
      "Agarwal Stores",
      "Agrawal General Store",
      "Aggarwal General Store",
      "Aggrawal General Store",
    ],
    url: origin,
    logo: `${origin}/icons/icon-512.png`,
    image: `${origin}/icons/icon-512.png`,
    ...(profile.phone ? { telephone: `+91${profile.phone}` } : {}),
    ...(profile.email ? { email: profile.email } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress: profile.address,
      addressLocality: "Nagothane",
      addressRegion: "Maharashtra",
      addressCountry: "IN",
    },
    areaServed: areas.map((name) => ({ "@type": "Place", name })),
  };
}

/** Cut to fit Google's snippet (about 160 characters) at a word, with "…" when anything was cut. */
export function clip(text: string, max = 160) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const word = cut.lastIndexOf(" ");
  return `${(word > max * 0.6 ? cut.slice(0, word) : cut).replace(/[\s,;:·–-]+$/, "")}…`;
}

/** A snippet that always ends with the local promise: the text gives way, never the delivery line. */
export const snippet = (text: string, tail = " Same-day home delivery in Nagothane.") => clip(text, 160 - tail.length) + tail;

const listed = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Product page snippet: what it is and costs first, the description next, local delivery always last. */
export function productDescription(p: Pick<CatalogItem, "name" | "description" | "variants">) {
  const v = p.variants[0];
  return snippet(`${p.name.en} (${v.label}), ${formatPrice(v.pricePaise)}. ${p.description.en}`);
}

/** An aisle in one line, from its products: the brands it stocks most (up to four) and its price range. */
export function aisleSummary(products: Pick<CatalogItem, "brand" | "variants">[]) {
  // one brand however its products spell it ("Camlin" and "camlin" used to be listed twice), shown as first seen
  const counts = new Map<string, { name: string; n: number }>();
  for (const p of products) {
    const name = p.brand?.trim();
    if (!name) continue;
    const seen = counts.get(name.toLowerCase());
    counts.set(name.toLowerCase(), { name: seen?.name ?? name, n: (seen?.n ?? 0) + 1 });
  }
  const brands = [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map(({ name }) => name);
  const prices = products.flatMap((p) => p.variants.map((v) => v.pricePaise));
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const range = prices.length ? (low === high ? formatPrice(low) : `${formatPrice(low)}–${formatPrice(high)}`) : "";
  return { count: products.length, brands, range };
}

/** The aisle's search snippet: its name, how many products, whose, at what prices, and same-day delivery. */
export function aisleDescription(name: string, products: Pick<CatalogItem, "brand" | "variants">[]) {
  const { count, brands, range } = aisleSummary(products);
  const from = brands.length ? `from ${listed(brands.length > 4 ? [...brands.slice(0, 4), "more"] : brands)}` : "";
  const what = [`${count} ${count === 1 ? "product" : "products"}`, from].filter(Boolean).join(" ");
  return snippet(`${name} at ${STORE}: ${what}${range ? `, ${range}` : ""}.`);
}

/** The site's own name, which Google shows above each result instead of guessing one from the domain. Home page only. */
export const websiteJsonLd = (origin: string) => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: STORE,
  alternateName: "agarwalonline.in",
  url: `${origin}/`,
});

/**
 * A section page's title (the site adds " | Agarwal Online"): what people type, "Stationery shop in
 * Nagothane", then as many of its shelves as fit in Google's ~60 characters.
 */
export function sectionTitle(name: string, shelves: string[]) {
  const base = `${name} shop in Nagothane`;
  let title = base;
  for (const shelf of shelves) {
    const next = title === base ? `${base}: ${shelf}` : `${title}, ${shelf}`;
    if (next.length + " | Agarwal Online".length > 60) break;
    title = next;
  }
  return title;
}

/** A section page's breadcrumb, for Google's result line: All products › Stationery. */
export const sectionJsonLd = (origin: string, section: { slug: string; name: string }) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "All products", item: `${origin}/catalog` },
    { "@type": "ListItem", position: 2, name: section.name, item: `${origin}/shop/${section.slug}` },
  ],
});

/** The FAQ's `[label](/href)` links as plain words, or with the full address for a reader that can't click. */
const plainLinks = (text: string, origin?: string) =>
  text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, href: string) => (origin ? `${label} (${origin}${href})` : label));

/** The home page's questions, in the words the page shows, for Google and AI answers to quote. */
export const faqJsonLd = (faq: { q: string; a: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: plainLinks(a) } })),
});

/**
 * /llms.txt (llmstxt.org): the shop in plain words for AI assistants (ChatGPT, Perplexity, Gemini, Claude),
 * so "stationery shop in Nagothane" or "Agrawal store Nagothane" is answered from the shop's own facts.
 * Built from the saved details, live sections and the home FAQ, never written by hand, so it can't promise
 * what the shop has changed or switched off.
 */
export function llmsText(
  origin: string,
  shop: Pick<TaxProfile, "legalName" | "address" | "phone" | "email">,
  areas: string[],
  sections: { slug: string; name: string; shelves: string[]; count: number }[],
  faq: { q: string; a: string }[],
) {
  const sells = listed(sections.map((section) => section.name.toLowerCase()));
  return [
    `# ${STORE}`,
    "",
    `> ${STORE} (${new URL(origin).host}) is the website of Agarwal General Store (also spelled Agrawal, Aggarwal or Aggrawal), a shop in Bazar Peth, Nagothane, Raigad district, Maharashtra, India.${sells ? ` People order ${sells} online for same-day home delivery from the shop.` : ""}`,
    "",
    `- Shop: ${shop.legalName}, ${shop.address}`,
    ...(shop.phone ? [`- Phone: +91 ${shop.phone}`] : []),
    ...(shop.email ? [`- Email: ${shop.email}`] : []),
    ...(areas.length ? [`- Delivers to: ${areas.join(", ")}`] : []),
    ...(sections.length
      ? [
          "",
          "## Sections",
          "",
          ...sections.map(
            (s) => `- [${s.name}](${origin}/shop/${s.slug}): ${s.count} ${s.count === 1 ? "product" : "products"}; ${s.shelves.join(", ")}`,
          ),
        ]
      : []),
    "",
    "## Questions people ask",
    ...faq.flatMap(({ q, a }) => ["", `### ${q}`, "", plainLinks(a, origin)]),
    "",
    "## More",
    "",
    `- [All products](${origin}/catalog): search, prices and stock`,
    `- [Check delivery area](${origin}/serviceability): by PIN code`,
    `- [Sitemap](${origin}/sitemap.xml): every product page`,
    "",
  ].join("\n");
}
