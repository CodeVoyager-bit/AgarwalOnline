"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { CONNECTION_ERROR } from "@/components/safe-action";
import { formatPrice } from "@/lib/display";
import { addOrderAction, answerOrderAction } from "@/lib/wholesale/actions";
import { findIn, paiseOf, type CounterShop } from "@/lib/wholesale/counter";
import type { Item } from "@/lib/wholesale/items";
import type { Answer, Order } from "@/lib/wholesale/orders";
import { rateFor, slabsText } from "@/lib/wholesale/rates";
import { countWords, unitWords, UNITS, type Unit } from "@/lib/wholesale/words";
import { newId } from "@/lib/new-id";
import { Picker } from "./picker";

type Row = { key: string; itemId?: string; name: string; unit: Unit; quantity: string; rate: string };
const wholeOf = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : 0);

/** The search box for items on an order, with "type it in" for one that isn't in the list. */
function ItemFinder({ items, label, add }: { items: Item[]; label: string; add: (row: Row, item?: Item) => void }) {
  return (
    <Picker
      label={label}
      placeholder="Name or short code"
      empty="No item with that code."
      find={(text) => [
        ...findIn(
          items,
          text,
          (item) => [item.name, item.category, item.unitNote],
          (item) => [item.shortCode, item.barcode],
        ).map((item) => ({
          key: item.id,
          label: item.name,
          detail: [unitWords(item.unit, item.unitNote), item.slabs.length ? `₹${slabsText(item.slabs)}` : "no rate yet"].join(" · "),
          pick: () => add({ key: newId(), itemId: item.id, name: item.name, unit: item.unit, quantity: String(item.slabs[0]?.minQuantity ?? item.step), rate: "" }, item),
        })),
        ...(/^\d+$/.test(text.trim())
          ? []
          : [{ key: "hand", label: `Type in “${text.trim()}”`, detail: "for something that isn’t in the list", pick: () => add({ key: newId(), name: text.trim(), unit: "piece", quantity: "1", rate: "" }) }]),
      ]}
    />
  );
}
function UnitSelect({ row, change }: { row: Row; change: (next: Partial<Row>) => void }) {
  return (
    <label>
      <span>Unit</span>
      <select aria-label={`Unit of ${row.name}`} value={row.unit} onChange={(event) => change({ unit: event.target.value as Unit })}>
        {UNITS.map((unit) => (
          <option key={unit.value} value={unit.value}>
            {unit.one}
          </option>
        ))}
      </select>
    </label>
  );
}

type Said = { answer: Answer | null; quantity: string; rate: string };
const ANSWERS: { value: Answer; label: string }[] = [
  { value: "have", label: "Have it" },
  { value: "only", label: "Only" },
  { value: "none", label: "Don’t have" },
];
/** Staff say, line by line, what the shop will get. Nobody but staff sees this; the shop sees the answer. */
export function AnswerOrder({ order, items, rates, discountPercent }: { order: Order; items: Item[]; rates: Record<string, number>; discountPercent: number }) {
  const router = useRouter();
  const asked = order.lines.filter((line) => !line.added);
  const [said, setSaid] = useState<Record<string, Said>>(() =>
    Object.fromEntries(
      asked.map((line) => {
        const rate = line.answerRatePaise ?? line.ratePaise;
        return [line.id, { answer: line.answer ?? null, quantity: line.answer === "only" ? String(line.answerQuantity) : "", rate: rate ? String(rate / 100) : "" }];
      }),
    ),
  );
  const [added, setAdded] = useState<Row[]>(() =>
    order.lines.filter((line) => line.added).map((line) => ({ key: line.id, itemId: line.itemId, name: line.name, unit: line.unit, quantity: String(line.answerQuantity ?? line.quantity), rate: String((line.answerRatePaise ?? 0) / 100) })),
  );
  const [reply, setReply] = useState(order.reply ?? "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const change = (id: string, next: Partial<Said>) => {
    setSaid((now) => ({ ...now, [id]: { ...now[id], ...next } }));
    setError("");
  };
  const changeAdded = (key: string, next: Partial<Row>) => {
    setAdded((now) => now.map((row) => (row.key === key ? { ...row, ...next } : row)));
    setError("");
  };
  const total =
    asked.reduce((sum, line) => {
      const now = said[line.id];
      const quantity = now.answer === "none" ? 0 : now.answer === "only" ? wholeOf(now.quantity) : line.quantity;
      return sum + quantity * (paiseOf(now.rate) ?? 0);
    }, 0) + added.reduce((sum, row) => sum + wholeOf(row.quantity) * (paiseOf(row.rate) ?? 0), 0);
  const send = () => {
    const open = asked.find((line) => !said[line.id].answer);
    if (open) return setError(`Answer every line first: ${open.name}.`);
    const bad = [...asked.map((line) => ({ name: line.name, rate: said[line.id].answer === "none" ? "1" : said[line.id].rate })), ...added].find((row) => !paiseOf(row.rate));
    if (bad) return setError(`${bad.name}: enter its rate.`);
    start(async () => {
      const result = await answerOrderAction({
        orderId: order.id,
        turn: order.turn,
        lines: asked.map((line) => {
          const now = said[line.id];
          return { lineId: line.id, answer: now.answer, quantity: now.answer === "only" ? wholeOf(now.quantity) : undefined, ratePaise: now.answer === "none" ? undefined : paiseOf(now.rate) };
        }),
        added: added.map((row) => ({ itemId: row.itemId, name: row.name, unit: row.unit, quantity: wholeOf(row.quantity), ratePaise: paiseOf(row.rate) })),
        reply,
      }).catch(() => ({ error: CONNECTION_ERROR }));
      if (result.error) setError(result.error);
      else router.refresh();
    });
  };
  return (
    <section className="panel wa-answer" aria-labelledby="answer-title">
      <div className="wa-answer-head">
        <h2 id="answer-title">What can we send?</h2>
        <button type="button" className="secondary-button" onClick={() => (setSaid((now) => Object.fromEntries(Object.entries(now).map(([id, row]) => [id, { ...row, answer: "have" as const }]))), setError(""))}>
          We have it all
        </button>
      </div>
      <ul className="wa-bill-lines">
        {asked.map((line) => {
          const now = said[line.id];
          const paise = paiseOf(now.rate) ?? 0;
          return (
            <li key={line.id} className={now.answer === "none" ? "is-none" : undefined}>
              <div className="wa-bill-name">
                <strong>{line.name}</strong>
                <small>
                  Asked for {countWords(line.quantity, line.unit)}
                  {line.ratePaise ? ` at ${formatPrice(line.ratePaise)}` : line.itemId ? ", no rate yet" : ", written in words"}
                </small>
              </div>
              <div className="wa-answer-row">
                <fieldset className="wa-pay">
                  <legend className="sr-only">{line.name}</legend>
                  {ANSWERS.map((answer) => (
                    <label key={answer.value}>
                      <input type="radio" name={line.id} checked={now.answer === answer.value} onChange={() => change(line.id, { answer: answer.value })} />
                      {answer.label}
                    </label>
                  ))}
                </fieldset>
                {now.answer === "only" && (
                  <label>
                    <span>How many</span>
                    <input className="wa-qty" aria-label={`How many ${line.name} we have`} inputMode="numeric" maxLength={5} autoComplete="off" autoFocus={!now.quantity} value={now.quantity} onChange={(event) => change(line.id, { quantity: event.target.value.replace(/\D/g, "") })} />
                  </label>
                )}
                {now.answer !== "none" && (
                  <label>
                    <span>Rate ₹</span>
                    <input className="wa-rate" aria-label={`Rate for one ${line.name}, in rupees`} inputMode="decimal" maxLength={12} autoComplete="off" value={now.rate} onChange={(event) => change(line.id, { rate: event.target.value })} />
                  </label>
                )}
              </div>
              {Boolean(line.ratePaise && paise > line.ratePaise && now.answer !== "none") && <p className="wa-bill-problem">Higher than the shop saw. It has to say OK first.</p>}
            </li>
          );
        })}
        {added.map((row) => (
          <li key={row.key}>
            <div className="wa-bill-name">
              <strong>{row.name}</strong>
              <small>Added by us</small>
            </div>
            <div className="wa-bill-boxes">
              <label>
                <span>Qty</span>
                <input className="wa-qty" aria-label={`How many ${row.name}`} inputMode="numeric" maxLength={5} autoComplete="off" value={row.quantity} onChange={(event) => changeAdded(row.key, { quantity: event.target.value.replace(/\D/g, "") })} />
              </label>
              {!row.itemId && <UnitSelect row={row} change={(next) => changeAdded(row.key, next)} />}
              <label>
                <span>Rate ₹</span>
                <input className="wa-rate" aria-label={`Rate for one ${row.name}, in rupees`} inputMode="decimal" maxLength={12} autoComplete="off" value={row.rate} onChange={(event) => changeAdded(row.key, { rate: event.target.value })} />
              </label>
              <button type="button" className="icon-button" aria-label={`Take ${row.name} off`} onClick={() => setAdded((now) => now.filter((other) => other.key !== row.key))}>
                <Trash2 size={18} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <ItemFinder
        items={items}
        label="Add something, like another brand instead"
        add={(row, item) => {
          const usual = item && rateFor(item, wholeOf(row.quantity) || 1, { ownPaise: rates[item.id], discountPercent }).ratePaise;
          setAdded((now) => [...now, { ...row, rate: usual ? String(usual / 100) : "" }]);
        }}
      />
      <label className="wa-note">
        A line to the shop
        <input value={reply} maxLength={300} autoComplete="off" placeholder="Packed by 4 pm" onChange={(event) => setReply(event.target.value)} />
      </label>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="primary-button" onClick={send} disabled={pending} aria-busy={pending}>
        {pending ? "Sending…" : `Send the answer · ${formatPrice(total)}`}
      </button>
    </section>
  );
}

/** "Add an order": what a shop asked for on the phone, on WhatsApp or on paper. */
export function NewOrder({ shops, items, shopId }: { shops: CounterShop[]; items: Item[]; shopId?: string }) {
  const router = useRouter();
  const [shop, setShop] = useState<CounterShop | null>(() => shops.find((row) => row.id === shopId) ?? null);
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState("");
  const [ifMissing, setIfMissing] = useState<"send" | "call">("send");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // pressed twice, or sent again after the net dropped, it is still one order
  const requestId = useRef<string | null>(null);
  const change = (key: string, next: Partial<Row>) => {
    setRows((now) => now.map((row) => (row.key === key ? { ...row, ...next } : row)));
    setError("");
  };
  const send = () => {
    if (!shop) return setError("Choose the shop first.");
    if (!rows.length) return setError("Add at least one item.");
    const bad = rows.find((row) => !wholeOf(row.quantity));
    if (bad) return setError(`${bad.name}: enter how many.`);
    requestId.current ??= newId();
    start(async () => {
      const result = await addOrderAction({
        requestId: requestId.current,
        shopId: shop.id,
        lines: rows.map((row) => ({ itemId: row.itemId, name: row.name, unit: row.unit, quantity: wholeOf(row.quantity) })),
        note,
        ifMissing,
      }).catch(() => ({ error: CONNECTION_ERROR, id: undefined }));
      if (result.id) router.push(`/admin/wholesale/orders/${result.id}`);
      else setError(result.error ?? "Unable to save. Please try again.");
    });
  };
  return (
    <section className="panel wa-answer" aria-label="The order">
      {shop ? (
        <div className="wa-answer-head">
          <h2>{shop.name}</h2>
          <button type="button" className="secondary-button" onClick={() => setShop(null)}>
            Change
          </button>
        </div>
      ) : (
        <Picker
          label="Shop"
          placeholder="Name or mobile number"
          autoFocus
          empty="No shop with that name or number. Add it under Shops & khata first."
          find={(text) =>
            findIn(
              shops,
              text,
              (row) => [row.name, row.town],
              (row) => row.phones,
            ).map((row) => ({ key: row.id, label: row.name, detail: [row.town, row.phones[0]].filter(Boolean).join(" · "), pick: () => (setShop(row), setError("")) }))
          }
        />
      )}
      {rows.length > 0 && (
        <ul className="wa-bill-lines">
          {rows.map((row) => (
            <li key={row.key}>
              <div className="wa-bill-name">
                <strong>{row.name}</strong>
                <small>{row.itemId ? unitWords(row.unit) : "Typed in"}</small>
              </div>
              <div className="wa-bill-boxes">
                <label>
                  <span>Qty</span>
                  <input className="wa-qty" aria-label={`How many ${row.name}`} inputMode="numeric" maxLength={5} autoComplete="off" value={row.quantity} onFocus={(event) => event.target.select()} onChange={(event) => change(row.key, { quantity: event.target.value.replace(/\D/g, "") })} />
                </label>
                {!row.itemId && <UnitSelect row={row} change={(next) => change(row.key, next)} />}
                <button type="button" className="icon-button" aria-label={`Take ${row.name} off`} onClick={() => setRows((now) => now.filter((other) => other.key !== row.key))}>
                  <Trash2 size={18} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ItemFinder
        items={items}
        label={rows.length ? "Next item" : "What did they ask for?"}
        add={(row) => {
          setRows((now) => (row.itemId && now.some((other) => other.itemId === row.itemId) ? now : [...now, row]));
          setError("");
        }}
      />
      <fieldset className="wa-pay">
        <legend>If something isn’t there</legend>
        <label>
          <input type="radio" name="missing" checked={ifMissing === "send"} onChange={() => setIfMissing("send")} />
          Send the rest
        </label>
        <label>
          <input type="radio" name="missing" checked={ifMissing === "call"} onChange={() => setIfMissing("call")} />
          Ask them first
        </label>
      </fieldset>
      <label className="wa-note">
        Note
        <input value={note} maxLength={500} autoComplete="off" onChange={(event) => setNote(event.target.value)} />
      </label>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="primary-button" onClick={send} disabled={pending} aria-busy={pending}>
        {pending ? "Saving…" : "Add this order"}
      </button>
    </section>
  );
}
