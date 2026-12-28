"use client";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { formatPrice } from "@/lib/display";
import { lower, marginOnMrp, minimumOf, nextSlab, quantityProblem, slabFor } from "@/lib/wholesale/rates";
import type { ShopItem } from "@/lib/wholesale/shop-items";
import { countWords } from "@/lib/wholesale/words";
import { useDraft } from "./draft";

/** The rates from each quantity up; the one this list has reached is marked. */
export function RateSlabs({ item, quantity = 0 }: { item: Pick<ShopItem, "slabs" | "step">; quantity?: number }) {
  if (item.slabs.length < 2) return null;
  const reached = quantity >= minimumOf(item) ? slabFor(item, quantity).minQuantity : null;
  return (
    <ul className="ws-slabs" aria-label="Your rates">
      {item.slabs.map((slab) => (
        <li key={slab.minQuantity} className={slab.minQuantity === reached ? "is-on" : undefined}>
          <span>{slab.minQuantity}+</span> <strong>{formatPrice(slab.pricePaise)}</strong>
        </li>
      ))}
    </ul>
  );
}

/**
 * How many of an item: Add puts in the smallest order, the steps go set by set, and a number can be typed
 * (shops buy by the hundred). Nothing here says how many there are: staff answer that once the list is sent.
 */
export function ShopQuantity({ item, onList = false }: { item: ShopItem; /** My list shows the line's amount itself. */ onList?: boolean }) {
  const { draft, change } = useDraft();
  const wanted = draft.lines[item.id] ?? 0;
  const [typed, setTyped] = useState<string | null>(null);
  const least = item.slabs.length ? minimumOf(item) : item.step;
  const quantity = typed === null ? wanted : Number(typed) || 0;
  const set = (next: number) => {
    setTyped(null);
    change((now) => {
      const lines = { ...now.lines };
      if (next > 0) lines[item.id] = next;
      else delete lines[item.id];
      return { ...now, lines };
    });
  };
  if (!wanted && typed === null)
    return item.available ? (
      <button type="button" className="add-button ws-add" onClick={() => set(least)} aria-label={`Add ${countWords(least, item.unit)} of ${item.name}`}>
        Add {least > 1 ? countWords(least, item.unit) : ""}
      </button>
    ) : (
      <p className="ws-out">Not available now</p>
    );
  const problem = quantity ? quantityProblem(item, quantity) : null;
  const next = nextSlab(item, quantity);
  const ratePaise = item.slabs.length ? slabFor(item, quantity).pricePaise : null;
  const margin = ratePaise && item.mrpPaise ? marginOnMrp(ratePaise, item.mrpPaise) : null;
  return (
    <div className="ws-buy">
      <div className="ws-stepper" role="group" aria-label={`Quantity of ${item.name}`}>
        <button type="button" onClick={() => set(quantity <= least ? 0 : Math.max(least, lower(item, quantity - 1)))} aria-label={quantity <= least ? `Take ${item.name} off the list` : `${item.step} fewer`}>
          <Minus size={18} aria-hidden="true" />
        </button>
        <input
          inputMode="numeric"
          pattern="[0-9]*"
          aria-label={`How many of ${item.name}`}
          aria-invalid={problem ? true : undefined}
          value={typed ?? String(wanted)}
          onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 5))}
          onFocus={(event) => event.target.select()}
          onBlur={() => typed !== null && set(Number(typed) || 0)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
        <button type="button" onClick={() => set(Math.max(least, lower(item, quantity) + item.step))} aria-label={`${item.step} more`}>
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
      {!problem && ratePaise && !onList && (
        <p className="ws-line-total">
          <strong>{formatPrice(ratePaise * quantity)}</strong>
          {margin && <span> · you earn {formatPrice(margin.paise * quantity)}</span>}
        </p>
      )}
      {!problem && next && (
        <p className="ws-next">
          {next.more} more for {formatPrice(next.pricePaise)} each
        </p>
      )}
      {problem && (
        <p role="alert" className="error-message">
          {problem}
        </p>
      )}
    </div>
  );
}
