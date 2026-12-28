"use client";
import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { formatPrice } from "@/lib/display";
import { findIn } from "@/lib/wholesale/counter";
import { marginOnMrp, packingWords } from "@/lib/wholesale/rates";
import type { ShopItem } from "@/lib/wholesale/shop-items";
import { unitWords } from "@/lib/wholesale/words";
import { ItemPhoto } from "./parts";
import { RateSlabs, ShopQuantity } from "./quantity";
import { useDraft } from "./draft";

/** One line of the rate list: what it is, what it costs this shop, what it earns, and how many. */
export function ShopItemRow({ item, canOrder }: { item: ShopItem; canOrder: boolean }) {
  const { draft } = useDraft();
  const [first] = item.slabs;
  const margin = first && item.mrpPaise ? marginOnMrp(first.pricePaise, item.mrpPaise) : null;
  return (
    <li className="ws-item">
      <ItemPhoto src={item.photo} size={72} />
      <div className="ws-item-body">
        <h3>{item.name}</h3>
        <p className="ws-item-rate">
          {first ? (
            <>
              <strong>{formatPrice(first.pricePaise)}</strong> a {unitWords(item.unit, item.unitNote)}
            </>
          ) : (
            <>Rate on asking, by the {unitWords(item.unit, item.unitNote)}</>
          )}
        </p>
        <p className="ws-pack-facts">
          {item.mrpPaise && <span>MRP {formatPrice(item.mrpPaise)}</span>}
          {margin && <span className="ws-margin">{margin.percent}% margin</span>}
          {packingWords(item) !== "Any quantity" && <span>{packingWords(item)}</span>}
        </p>
        <RateSlabs item={item} quantity={draft.lines[item.id]} />
        {canOrder ? <ShopQuantity item={item} /> : !item.available && <p className="ws-out">Not available now</p>}
      </div>
    </li>
  );
}

const PAGE = 60;
/** The whole list, searched on the phone: it answers as you type, with a weak connection too. */
export function ShopItems({ items, canOrder, startWith = "" }: { items: ShopItem[]; canOrder: boolean; startWith?: string }) {
  const [query, setQuery] = useState(startWith);
  const [category, setCategory] = useState("");
  const [shown, setShown] = useState(PAGE);
  const { count } = useDraft();
  const typed = useDeferredValue(query);
  const categories = useMemo(() => [...new Set(items.flatMap((item) => item.category ?? []))].sort((a, b) => a.localeCompare(b)), [items]);
  const found = useMemo(() => {
    const inCategory = category ? items.filter((item) => item.category === category) : items;
    return typed.trim() ? findIn(inCategory, typed, (item) => [item.name, item.category], () => [], inCategory.length) : inCategory;
  }, [items, category, typed]);
  return (
    <>
      <form
        role="search"
        className="ws-filter"
        data-live=""
        onSubmit={(event) => {
          event.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        <div className="ws-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search items"
            placeholder="Search pens, notebooks, toys…"
            enterKeyHint="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShown(PAGE);
            }}
          />
        </div>
        {categories.length > 1 && (
          <div className="ws-pick">
            <select
              aria-label="Category"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                setShown(PAGE);
              }}
            >
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </div>
        )}
      </form>
      <p className="muted ws-count" role="status">
        {found.length} {found.length === 1 ? "item" : "items"}
      </p>
      <ul className="ws-items">
        {found.slice(0, shown).map((item) => (
          <ShopItemRow key={item.id} item={item} canOrder={canOrder} />
        ))}
      </ul>
      {found.length > shown && (
        <p className="ws-more">
          <button type="button" className="secondary-button" onClick={() => setShown((now) => now + PAGE)}>
            Show more
          </button>
        </p>
      )}
      {canOrder && !found.length && (
        <p>
          We may still have it. <Link href="/order#write">Write it in words on your list</Link> and we’ll tell you.
        </p>
      )}
      {canOrder && count > 0 && (
        <p className="ws-list-bar">
          <Link className="primary-button" href="/order">
            See my list ({count})
          </Link>
        </p>
      )}
    </>
  );
}
