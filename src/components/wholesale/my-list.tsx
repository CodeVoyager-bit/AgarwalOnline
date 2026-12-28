"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Trash2 } from "lucide-react";
import { MAX_BYTES, shrink } from "@/components/photo-input";
import { formatPrice } from "@/lib/display";
import { quantityProblem, slabFor } from "@/lib/wholesale/rates";
import { listPhotoAction, sendOrderAction } from "@/lib/wholesale/shop-actions";
import type { ShopItem } from "@/lib/wholesale/shop-items";
import { countWords, UNITS, type Unit } from "@/lib/wholesale/words";
import { useDraft, type Draft } from "./draft";
import { ItemPhoto } from "./parts";
import { ShopQuantity } from "./quantity";

const LOST = "Couldn’t reach us. Your list is safe on this phone: check your connection and tap again.";

/** "Order again": puts an earlier order's items on the list, beside what is there. */
export function AgainButton({ lines, className = "secondary-button" }: { lines: Draft["lines"]; className?: string }) {
  const { change } = useDraft();
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        change((now) => ({ ...now, lines: { ...now.lines, ...lines } }));
        router.push("/order");
      }}
    >
      Order again
    </button>
  );
}

function WriteOne() {
  const { change } = useDraft();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<Unit>("piece");
  const box = useRef<HTMLInputElement>(null);
  return (
    <form
      id="write"
      className="ws-write-one"
      onSubmit={(event) => {
        event.preventDefault();
        change((now) => ({ ...now, written: [...now.written, { name: name.trim(), quantity: Number(quantity), unit }] }));
        setName("");
        setQuantity("");
        box.current?.focus();
      }}
    >
      <h2>Not in the list? Write it here</h2>
      <label>
        Item
        <input ref={box} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} pattern=".*\S.*" placeholder="Blue chart paper, big" required />
      </label>
      <div className="ws-write-how-many">
        <label>
          How many
          <input inputMode="numeric" pattern="[1-9][0-9]{0,3}|10000" title="A whole number up to 10000" value={quantity} onChange={(event) => setQuantity(event.target.value.replace(/\D/g, ""))} required />
        </label>
        <label>
          Of what
          <select value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
            {UNITS.map((one) => (
              <option key={one.value} value={one.value}>
                {one.many}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary-button">Add</button>
      </div>
    </form>
  );
}

/** The list a shop is putting together, kept on its phone until it is sent. */
export function MyList({ items, minimumPaise }: { items: ShopItem[]; minimumPaise: number }) {
  const { draft, count, change, clear } = useDraft();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [sending, send] = useTransition();
  const [adding, addPhoto] = useTransition();
  const byId = new Map(items.map((item) => [item.id, item]));
  const lines = Object.entries(draft.lines).map(([id, quantity]) => ({ id, quantity, item: byId.get(id) }));
  const known = lines.reduce((sum, { item, quantity }) => sum + (item?.slabs.length ? slabFor(item, quantity).pricePaise * quantity : 0), 0);
  const unpriced = draft.written.length > 0 || Boolean(draft.photo) || lines.some(({ item }) => !item?.slabs.length);
  const wrong = lines.find(({ item, quantity }) => !item || quantityProblem(item, quantity));
  const short = !unpriced && minimumPaise > known ? minimumPaise - known : 0;
  const drop = (id: string) =>
    change((now) => {
      const rest = { ...now.lines };
      delete rest[id];
      return { ...now, lines: rest };
    });
  return (
    <div className="ws-basket-grid">
      <div>
        {count === 0 && (
          <p>
            Your list is empty. <Link href="/items">Pick from our items</Link>, write an item below, or add a photo of your paper list.
          </p>
        )}
        <ul className="ws-items">
          {lines.map(({ id, item, quantity }) => (
            <li key={id} className="ws-item">
              <ItemPhoto src={item?.photo} size={56} />
              <div className="ws-item-body">
                <h3>{item?.name ?? "An item we no longer list"}</h3>
                {item?.slabs.length ? (
                  <p className="ws-pack-facts">
                    <span>
                      {formatPrice(slabFor(item, quantity).pricePaise)} × {countWords(quantity, item.unit)}
                    </span>
                    <strong>{formatPrice(slabFor(item, quantity).pricePaise * quantity)}</strong>
                  </p>
                ) : (
                  item && <p className="ws-pack-facts">We’ll tell you the rate</p>
                )}
                {item && !item.available && <p className="ws-out">Not available now. You can still ask for it.</p>}
                {item && <ShopQuantity item={item} onList />}
                <button type="button" className="ws-remove" onClick={() => drop(id)}>
                  Take off<span className="sr-only"> {item?.name}</span>
                </button>
              </div>
            </li>
          ))}
          {draft.written.map((line, index) => (
            <li key={`${index}-${line.name}`} className="ws-item">
              <div className="ws-item-body">
                <h3>{line.name}</h3>
                <p className="ws-pack-facts">
                  <span>{countWords(line.quantity, line.unit)}</span>
                  <span>We’ll tell you the rate</span>
                </p>
                <button type="button" className="ws-remove" onClick={() => change((now) => ({ ...now, written: now.written.filter((_, at) => at !== index) }))}>
                  Take off<span className="sr-only"> {line.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
        <WriteOne />
        <section className="ws-list-photo" aria-labelledby="photo-title">
          <h2 id="photo-title">Or a photo of your paper list</h2>
          {draft.photo ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a private photo behind the sign-in, which the image resizer can't open */}
              <img src={draft.photo.url} alt="Your paper list" />
              <button type="button" className="ws-remove" onClick={() => change((now) => ({ ...now, photo: undefined }))}>
                <Trash2 size={16} aria-hidden="true" /> Take the photo off
              </button>
            </>
          ) : (
            <label className="secondary-button ws-photo-button">
              <Camera size={18} aria-hidden="true" /> {adding ? "Adding…" : "Add a photo"}
              <input
                type="file"
                className="sr-only"
                accept="image/jpeg,image/png,image/webp"
                disabled={adding}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  setError(null);
                  addPhoto(async () => {
                    try {
                      const small = await shrink(file);
                      if (small.size > MAX_BYTES) return setError("This photo is too large. Please choose a smaller one.");
                      const form = new FormData();
                      form.set("file", small);
                      const { photo, error: problem } = await listPhotoAction(form);
                      if (photo) change((now) => ({ ...now, photo }));
                      else setError(problem ?? LOST);
                    } catch {
                      setError(LOST);
                    }
                  });
                }}
              />
            </label>
          )}
        </section>
      </div>
      <form
        className="ws-summary ws-checkout"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          send(async () => {
            try {
              const { id, error: problem } = await sendOrderAction({
                requestId: draft.requestId,
                lines: [...lines.map((line) => ({ itemId: line.id, name: line.item?.name, quantity: line.quantity })), ...draft.written],
                note: draft.note,
                ifMissing: draft.ifMissing ?? "send",
                photoId: draft.photo?.id,
              });
              if (!id) return setError(problem ?? LOST);
              clear();
              router.push(`/orders/${id}?sent=1`);
            } catch {
              setError(LOST);
            }
          });
        }}
      >
        <p className="ws-sum">
          <span>{unpriced && known > 0 ? "So far" : "Total"}</span>
          <strong>{known ? formatPrice(known) : "We’ll tell you"}</strong>
        </p>
        {unpriced && known > 0 && <p className="muted">We add the rates of what you wrote or photographed when we answer.</p>}
        {short > 0 && count > 0 && (
          <p className="ws-short">
            The smallest order is {formatPrice(minimumPaise)}. Add {formatPrice(short)} more.
          </p>
        )}
        <fieldset className="ws-pay">
          <legend>If we don’t have something</legend>
          {(
            [
              ["send", "Send the rest", "We pack what we have"],
              ["call", "Ask me first", "We wait for your OK"],
            ] as const
          ).map(([value, label, says]) => (
            <label key={value}>
              <input type="radio" name="ifMissing" value={value} checked={(draft.ifMissing ?? "send") === value} onChange={() => change((now) => ({ ...now, ifMissing: value }))} />
              <span>
                {label}
                <small>{says}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <label>
          Anything else? (optional)
          <textarea rows={2} maxLength={500} value={draft.note ?? ""} onChange={(event) => change((now) => ({ ...now, note: event.target.value }))} />
        </label>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        {wrong && <p className="error-message">Check {wrong.item?.name ?? "the item we no longer list"} first.</p>}
        <button className="primary-button" disabled={sending || adding || !count || Boolean(wrong) || short > 0}>
          {sending ? "Sending…" : "Send my list"}
        </button>
        <p className="muted">You pay nothing now. We check what we have and answer here.</p>
      </form>
    </div>
  );
}
