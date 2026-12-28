"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CONNECTION_ERROR } from "@/components/safe-action";
import { formatPrice } from "@/lib/display";
import { copyItemsAction } from "@/lib/wholesale/actions";
import type { CopySource } from "@/lib/wholesale/copy";
import { ItemPhoto } from "./parts";

/** Agarwal Online's products by section, to tick and copy. What is in the wholesale list already is shown, not offered. */
export function CopyPicker({ sources }: { sources: CopySource[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [rate, setRate] = useState<"less" | "blank">("less");
  const [percent, setPercent] = useState("15");
  const [said, setSaid] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(
    () =>
      sources.flatMap((source) => {
        const products = source.products.filter((product) => words.every((word) => product.name.toLowerCase().includes(word)));
        return products.length ? [{ category: source.category, products }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words come from the query
    [sources, query],
  );
  const toggle = (ids: string[], on: boolean) =>
    setPicked((now) => {
      const next = new Set(now);
      for (const id of ids) if (on) next.add(id);
        else next.delete(id);
      return next;
    });
  const copy = () =>
    start(async () => {
      setSaid(null);
      const lessPercent = rate === "blank" ? null : percent.trim() ? Number(percent) : NaN;
      if (Number.isNaN(lessPercent)) return setSaid({ text: "Enter how many percent less, like 15.", error: true });
      const result = await copyItemsAction({ packIds: [...picked], lessPercent }).catch(() => ({ error: CONNECTION_ERROR, success: undefined }));
      if (result.error) return setSaid({ text: result.error, error: true });
      setPicked(new Set());
      setSaid({ text: result.success ?? "Copied." });
      router.refresh();
    });
  return (
    <div className="wa-copy">
      <label className="wa-find">
        Find a product
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Reynolds" maxLength={80} />
      </label>
      {shown.map((source) => {
        const free = source.products.flatMap((product) => product.packs.filter((pack) => !pack.copied).map((pack) => pack.id));
        const on = free.filter((id) => picked.has(id)).length;
        return (
          <details key={source.category} className="wa-copy-group" open={words.length > 0 || undefined}>
            <summary>
              <strong>{source.category}</strong>
              <span>
                {on ? `${on} of ${free.length} ticked` : `${free.length} to copy`}
              </span>
            </summary>
            {free.length > 0 && (
              <label className="checkbox-label">
                <input type="checkbox" checked={on === free.length} onChange={(event) => toggle(free, event.target.checked)} /> All of {source.category}
              </label>
            )}
            <ul>
              {source.products.map((product) => (
                <li key={product.packs[0].id}>
                  <ItemPhoto src={product.photo} size={40} />
                  <div>
                    <span>{product.name}</span>
                    {product.packs.map((pack) =>
                      pack.copied ? (
                        <small key={pack.id} className="muted">
                          {pack.label}: in the list already
                        </small>
                      ) : (
                        <label key={pack.id} className="checkbox-label">
                          <input type="checkbox" checked={picked.has(pack.id)} onChange={(event) => toggle([pack.id], event.target.checked)} />
                          <span>
                            {pack.label} · {formatPrice(pack.pricePaise)}
                            {pack.mrpPaise > pack.pricePaise ? `, MRP ${formatPrice(pack.mrpPaise)}` : ""}
                            <span className="sr-only"> of {product.name}</span>
                          </span>
                        </label>
                      ),
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      {!shown.length && <p className="muted">No product matches “{query}”.</p>}
      <div className="wa-bar">
        <fieldset>
          <legend className="sr-only">Their wholesale rate</legend>
          <label className="checkbox-label">
            <input type="radio" name="rate" checked={rate === "less"} onChange={() => setRate("less")} />
            <span>
              Shop price less{" "}
              <input aria-label="Percent less" value={percent} onChange={(event) => (setPercent(event.target.value), setRate("less"))} inputMode="decimal" maxLength={4} />%
            </span>
          </label>
          <label className="checkbox-label">
            <input type="radio" name="rate" checked={rate === "blank"} onChange={() => setRate("blank")} /> No rate yet
          </label>
        </fieldset>
        <button type="button" className="primary-button" disabled={!picked.size || pending} aria-busy={pending} onClick={copy}>
          {pending ? "Copying…" : picked.size ? `Copy ${picked.size} ${picked.size === 1 ? "item" : "items"}` : "Tick items to copy"}
        </button>
        {said && (
          <p role={said.error ? "alert" : "status"} className={said.error ? "error-message" : "success-message"}>
            {said.text}
          </p>
        )}
      </div>
    </div>
  );
}
