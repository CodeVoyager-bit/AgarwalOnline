import Image from "next/image";
import { productImages } from "@/lib/catalog/images";
import type { AgainLine } from "@/lib/catalog/order-again";
import { formatPrice } from "@/lib/display";
import type { Locale } from "@/lib/locale-types";
import { AisleIcon } from "./aisle-icon";
import { OrderAgainButton } from "./order-again-button";

const WORDS = {
  en: {
    add: "Add all to basket",
    inBasket: "In your basket",
    view: "View basket",
    items: (n: number) => `${n} item${n === 1 ? "" : "s"}`,
    more: (n: number) => `+ ${n} more item${n === 1 ? "" : "s"}`,
    missing: (n: number) => `${n} not available now`,
  },
  mr: {
    add: "सर्व बास्केटमध्ये टाका",
    inBasket: "बास्केटमध्ये आहे",
    view: "बास्केट पहा",
    items: (n: number) => `${n} वस्तू`,
    more: (n: number) => `+ आणखी ${n} वस्तू`,
    missing: (n: number) => `${n} सध्या उपलब्ध नाही`,
  },
};
const SHOWN = 4;

/** The last order as one card: what was in it, today's price, and a single button to put it all in the basket. */
export function OrderAgain({ orderId, lines, missing, locale }: { orderId: string; lines: AgainLine[]; missing: number; locale: Locale }) {
  const t = WORDS[locale];
  const total = lines.reduce((sum, line) => sum + line.variant.pricePaise * line.quantity, 0);
  return (
    <div className="again-card">
      <ul className="again-lines">
        {lines.slice(0, SHOWN).map(({ product, variant, quantity }) => {
          const image = product.image ?? productImages[product.slug];
          return (
            <li key={variant.id}>
              <span className="again-thumb">{image ? <Image src={image} alt="" fill sizes="48px" /> : <AisleIcon slug={product.categorySlug} />}</span>
              <span className="again-name">
                <strong>{product.name[locale]}</strong>
                <small>
                  {variant.label} · ×{quantity}
                </small>
              </span>
              <b>{formatPrice(variant.pricePaise * quantity)}</b>
            </li>
          );
        })}
      </ul>
      {lines.length > SHOWN && <p className="again-more">{t.more(lines.length - SHOWN)}</p>}
      <div className="again-foot">
        <p className="again-sum">
          <strong>{formatPrice(total)}</strong>
          <span>
            {t.items(lines.length)}
            {missing > 0 && ` · ${t.missing(missing)}`}
          </span>
        </p>
        <OrderAgainButton
          orderId={orderId}
          wants={lines.map((line) => ({ variantId: line.variant.id, quantity: line.quantity }))}
          labels={{ add: t.add, inBasket: t.inBasket, view: t.view }}
        />
      </div>
    </div>
  );
}
