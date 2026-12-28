"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, PauseCircle, Trash2, WifiOff, X } from "lucide-react";
import { formatIst, formatPrice } from "@/lib/display";
import { GST_RATES } from "@/lib/tax/gst";
import { findIn, newDraft, PAY_CHOICES, readDraft, type CounterData, type CounterDraft, type CounterLine, type CounterShop, type CounterTerms, type SavedBill } from "@/lib/wholesale/counter";
import { slabsText } from "@/lib/wholesale/rates";
import { countWords, EWAY_PAISE, PAY_WAYS, SHOP_STATE_LABELS, unitWords, UNITS } from "@/lib/wholesale/words";
import { newId } from "@/lib/new-id";
import { ItemPhoto } from "./parts";
import { Picker } from "./picker";
import { PrintBill } from "./print-bill";

const DRAFT = "wa-bill";
const HELD = "wa-bills-held";
const DAY = { day: "numeric", month: "short" } as const;
/** How long between tries while there is no internet. */
const AGAIN_MS = 5_000;

function stored<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
const begun = (draft: CounterDraft) => Boolean(draft.lines.length || draft.waiting);

/** The New bill page. It lives in the browser: what is typed stays on this device until the server has the bill. */
export function Counter(props: { data: CounterData; start: Partial<CounterDraft> | null }) {
  // what is kept on the device can only be read there
  const here = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return here ? <CounterPage {...props} /> : <p className="muted wa-counter-wait">Opening the counter…</p>;
}

function CounterPage({ data, start }: { data: CounterData; start: Partial<CounterDraft> | null }) {
  const router = useRouter();
  // a bill already begun here goes on, unless the page was opened for something else: then it waits on hold
  const [first] = useState(() => {
    const kept = stored<CounterDraft>(DRAFT);
    const held = stored<CounterDraft[]>(HELD) ?? [];
    if (!start) return { draft: kept ?? newDraft(), held };
    if (kept && start.source && kept.source === start.source) return { draft: kept, held };
    return { draft: newDraft(start), held: kept && begun(kept) ? [kept, ...held] : held };
  });
  const [draft, setDraft] = useState(first.draft);
  const [held, setHeld] = useState(first.held);
  const [terms, setTerms] = useState<CounterTerms | "failed" | null>(null);
  const [saved, setSaved] = useState<SavedBill | null>(null);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [round, setRound] = useState(0);
  const itemBox = useRef<HTMLInputElement>(null);
  const quantityBoxes = useRef(new Map<string, HTMLInputElement>());
  const toFocus = useRef<string | null>(null);

  useEffect(() => {
    localStorage.setItem(DRAFT, JSON.stringify(draft));
  }, [draft]);
  useEffect(() => {
    localStorage.setItem(HELD, JSON.stringify(held));
  }, [held]);

  const loaded = terms && terms !== "failed" && terms.shop.id === draft.shopId ? terms : null;
  const now = useMemo(() => readDraft(draft, data, loaded), [draft, data, loaded]);
  const { shop, sums } = now;
  const waiting = draft.waiting;
  const change = (next: Partial<CounterDraft>) => {
    setDraft((before) => ({ ...before, ...next }));
    setError("");
  };
  const changeLine = (key: string, next: Partial<CounterLine>) => {
    setDraft((before) => ({ ...before, lines: before.lines.map((line) => (line.key === key ? { ...line, ...next } : line)) }));
    setError("");
  };

  // the shop's own rates and what it owes, fresh each time one is picked
  const shopId = draft.shopId;
  useEffect(() => {
    if (!shopId) return;
    const stop = new AbortController();
    fetch(`/api/wholesale/shops/${shopId}`, { signal: stop.signal })
      .then((response) => (response.ok ? (response.json() as Promise<CounterTerms>) : Promise.reject(Error("terms"))))
      .then((loadedTerms) => {
        setTerms(loadedTerms);
        // "Wait a moment: the shop's own rates are still loading" is over
        setError("");
      })
      .catch(() => !stop.signal.aborted && setTerms("failed"));
    return () => stop.abort();
  }, [shopId, round]);

  // a new line's quantity box takes the cursor once it is on the page
  useEffect(() => {
    if (!toFocus.current) return;
    const box = quantityBoxes.current.get(toFocus.current);
    toFocus.current = null;
    box?.focus();
    box?.select();
  });

  // Save: exactly this bill, again and again until the server answers. Its requestId keeps it one bill.
  const input = waiting?.input;
  useEffect(() => {
    if (!input) return;
    let over = false;
    let tries = waiting?.tries ?? 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    const go = async () => {
      if (busy || over) return;
      busy = true;
      clearTimeout(timer);
      let answer: { bill?: SavedBill; error?: string } | null = null;
      try {
        const response = await fetch("/api/wholesale/bills", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...input, waited: tries }),
          signal: AbortSignal.timeout(20_000),
        });
        // the server restarting looks the same as no internet: the bill waits
        if (response.status < 500) answer = await response.json();
      } catch {
        // no connection, or something else answered in the server's place
      }
      busy = false;
      if (over) return;
      if (answer?.bill) {
        setSaved(answer.bill);
        setDraft(newDraft());
        setTerms(null);
        setError("");
        setAsked(false);
        // back to the plain address, and either way the newest items and rates for the next bill
        if (window.location.search) router.replace("/admin/wholesale/bill", { scroll: false });
        else router.refresh();
        window.scrollTo({ top: 0 });
      } else if (answer?.error) {
        setError(answer.error);
        setDraft((before) => ({ ...before, waiting: undefined }));
        setRound((count) => count + 1);
      } else {
        tries += 1;
        setDraft((before) => (before.waiting ? { ...before, waiting: { ...before.waiting, tries } } : before));
        timer = setTimeout(go, AGAIN_MS);
      }
    };
    void go();
    window.addEventListener("online", go);
    return () => {
      over = true;
      clearTimeout(timer);
      window.removeEventListener("online", go);
    };
    // the count of tries changes while it waits; only a new bill starts this again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);

  const save = () => {
    setAsked(true);
    if (now.problem) return setError(now.problem);
    if (shop && !loaded) return setError(terms === "failed" ? `${shop.name}’s own rates didn’t load. Tap Try again beside the shop first.` : "Wait a moment: the shop’s own rates are still loading.");
    setSaved(null);
    setDraft((before) => ({ ...before, waiting: { input: now.input, tries: 0 } }));
  };
  const addItem = (line: Omit<CounterLine, "key" | "quantity" | "rate" | "gst" | "keep">, quantity: string) => {
    const there = line.itemId ? draft.lines.find((row) => row.itemId === line.itemId) : undefined;
    const key = there?.key ?? newId();
    if (!there) change({ lines: [...draft.lines, { ...line, key, quantity, rate: null, gst: "", keep: false }] });
    else change({});
    toFocus.current = key;
  };
  const hold = () => {
    setHeld((before) => [draft, ...before]);
    setDraft(newDraft());
    setError("");
    setAsked(false);
  };
  const takeBack = (back: CounterDraft) => {
    setHeld((before) => [...(begun(draft) ? [draft] : []), ...before.filter((row) => row.requestId !== back.requestId)]);
    setDraft(back);
    setSaved(null);
    setError("");
  };

  const findShops = (text: string) =>
    findIn(
      data.shops,
      text,
      (row) => [row.name, row.town, row.gstin],
      (row) => row.phones,
    ).map((row) => ({ key: row.id, label: row.name, detail: [row.town, row.phones[0], row.status !== "approved" && SHOP_STATE_LABELS[row.status]].filter(Boolean).join(" · "), pick: () => pickShop(row) }));
  const pickShop = (row: CounterShop | null) => {
    setSaved(null);
    change({ shopId: row?.id ?? null, pay: !row && draft.pay === "udhaar" ? "cash" : draft.pay });
    itemBox.current?.focus();
  };
  const findItems = (text: string) => {
    const typed = text.trim();
    return [
      ...findIn(
        data.items,
        text,
        (item) => [item.name, item.category, item.unitNote],
        (item) => [item.shortCode, item.barcode],
      ).map((item) => ({
        key: item.id,
        label: item.name,
        detail: [item.shortCode, unitWords(item.unit, item.unitNote), item.slabs.length ? `₹${slabsText(item.slabs)}` : "no rate yet", !item.available && "marked not available"].filter(Boolean).join(" · "),
        pick: () => addItem({ itemId: item.id, name: item.name, unit: item.unit }, String(item.slabs[0]?.minQuantity ?? item.step)),
      })),
      // digits only is a code that isn't in the list, not a name
      ...(/^\d+$/.test(typed) ? [] : [{ key: "hand", label: `Type in “${typed}” by hand`, detail: "for something that isn’t in the list", pick: () => addItem({ name: typed, unit: "piece" }, "1") }]),
    ];
  };
  const owes = loaded?.owedPaise ?? 0;
  const room = shop ? shop.creditLimitPaise - Math.max(0, owes) : 0;

  return (
    <div className="wa-counter">
      {data.test && <p className="notice">Testing is on: this makes a TEST bill with a TEST number. It counts for nothing and is cleared before you start for real.</p>}
      {saved && (
        <section className="wa-saved" role="status">
          <CheckCircle2 size={26} aria-hidden="true" />
          <div>
            <h2>
              <Link href={`/admin/wholesale/bills/${saved.id}`}>{saved.number}</Link> is saved
            </h2>
            <p>
              {saved.name ?? "Walk-in"} · <strong>{formatPrice(saved.totalPaise)}</strong>
              {saved.udhaarPaise ? ` · ${formatPrice(saved.udhaarPaise)} on udhaar` : " · paid"}
            </p>
            <PrintBill id={saved.id} text={saved.text} phone={saved.phone} />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => setSaved(null)}>
            <X size={18} />
          </button>
        </section>
      )}
      {held.length > 0 && !waiting && (
        <ul className="wa-held" aria-label="Bills on hold">
          {held.map((row) => {
            const total = readDraft(row, data, null);
            return (
              <li key={row.requestId}>
                <button type="button" onClick={() => takeBack(row)}>
                  <strong>{total.shop?.name || row.buyer.name || "Walk-in"}</strong> {row.lines.length} {row.lines.length === 1 ? "item" : "items"} <span>Take back</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <fieldset className="wa-counter-grid" disabled={Boolean(waiting)}>
        <div className="wa-counter-main">
          <section className="panel wa-who" aria-label="Who is buying">
            {shop ? (
              <div className="wa-who-shop">
                <div>
                  <h2>
                    <Link href={`/admin/wholesale/shops/${shop.id}`} target="_blank">
                      {shop.name}
                    </Link>
                  </h2>
                  <p>
                    {[shop.town, shop.phones[0]].filter(Boolean).join(" · ")}
                    {shop.discountPercent ? ` · ${shop.discountPercent}% off every normal rate` : ""}
                  </p>
                </div>
                <button type="button" className="secondary-button" onClick={() => pickShop(null)}>
                  Change
                </button>
                {loaded ? (
                  <p className={`wa-owes${loaded.latePaise ? " is-late" : ""}`}>
                    {owes > 0 ? <strong>Owes {formatPrice(owes)}</strong> : <strong>{owes < 0 ? `${formatPrice(-owes)} kept in advance` : "Owes nothing"}</strong>}
                    {loaded.latePaise ? ` · ${formatPrice(loaded.latePaise)} is late` : ""}
                    {shop.status !== "approved" ? ` · ${SHOP_STATE_LABELS[shop.status]}: pays in full` : shop.creditLimitPaise ? ` · udhaar left ${formatPrice(Math.max(0, room))}${shop.allowNext ? ", next bill allowed" : ""}` : " · no udhaar"}
                  </p>
                ) : terms === "failed" ? (
                  <p className="error-message">
                    Its own rates and khata didn’t load.{" "}
                    <button type="button" className="link-button" onClick={() => (setTerms(null), setRound((count) => count + 1))}>
                      Try again
                    </button>
                  </p>
                ) : (
                  <p className="muted">Reading its rates and khata…</p>
                )}
              </div>
            ) : (
              <>
                <Picker label="Shop" placeholder="Name or mobile number" find={findShops} autoFocus={!start && !draft.lines.length} empty="No shop with that name or number. Leave it empty for a walk-in." />
                <details className="wa-buyer" open={now.needsName || Boolean(draft.buyer.name) || undefined}>
                  <summary>Walk-in{draft.buyer.name ? `: ${draft.buyer.name}` : ". Name on the bill?"}</summary>
                  <div className="wa-row">
                    <label>
                      Name
                      <input value={draft.buyer.name} maxLength={80} autoComplete="off" onChange={(event) => change({ buyer: { ...draft.buyer, name: event.target.value } })} />
                    </label>
                    <label>
                      Mobile
                      <input value={draft.buyer.phone} inputMode="numeric" maxLength={14} autoComplete="off" onChange={(event) => change({ buyer: { ...draft.buyer, phone: event.target.value } })} />
                    </label>
                    <label>
                      Address
                      <input value={draft.buyer.address} maxLength={300} autoComplete="off" onChange={(event) => change({ buyer: { ...draft.buyer, address: event.target.value } })} />
                    </label>
                    <label>
                      GSTIN
                      <input value={draft.buyer.gstin} maxLength={15} autoCapitalize="characters" autoComplete="off" onChange={(event) => change({ buyer: { ...draft.buyer, gstin: event.target.value.toUpperCase() } })} />
                    </label>
                  </div>
                </details>
              </>
            )}
          </section>

          <section className="panel wa-goods" aria-label="Items on the bill">
            {now.lines.length > 0 && (
              <ol className="wa-bill-lines">
                {now.lines.map(({ line, item, quantity, ratePaise, usual, typed, gst, problem }) => {
                  const last = line.itemId ? loaded?.last[line.itemId] : undefined;
                  const differs = typed && usual?.ratePaise != null && ratePaise !== usual.ratePaise;
                  return (
                    <li key={line.key}>
                      <ItemPhoto src={item?.photo} size={40} />
                      <div className="wa-bill-name">
                        <strong>{line.name}</strong>
                        <small>
                          {item
                            ? [
                                unitWords(item.unit, item.unitNote),
                                item.mrpPaise && `MRP ${formatPrice(item.mrpPaise)}`,
                                usual?.normalPaise ? `Normal ${formatPrice(usual.normalPaise)}` : "No normal rate",
                                usual?.from === "own" && `This shop’s rate ${formatPrice(usual.ratePaise!)}`,
                                usual?.from === "discount" && `Less ${shop?.discountPercent}%: ${formatPrice(usual.ratePaise!)}`,
                                last && `Last given ${formatPrice(last.ratePaise)} on ${formatIst(last.at, DAY)}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : "Typed in by hand"}
                        </small>
                      </div>
                      <div className="wa-bill-boxes">
                        <label>
                          <span>Qty</span>
                          <input
                            ref={(box) => {
                              if (box) quantityBoxes.current.set(line.key, box);
                              else quantityBoxes.current.delete(line.key);
                            }}
                            className="wa-qty"
                            aria-label={`How many ${line.name}`}
                            inputMode="numeric"
                            value={line.quantity}
                            maxLength={5}
                            autoComplete="off"
                            enterKeyHint="next"
                            onFocus={(event) => event.target.select()}
                            onChange={(event) => changeLine(line.key, { quantity: event.target.value.replace(/\D/g, "") })}
                            onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), itemBox.current?.focus())}
                          />
                        </label>
                        {!item && (
                          <label>
                            <span>Unit</span>
                            <select aria-label={`Unit of ${line.name}`} value={line.unit} onChange={(event) => changeLine(line.key, { unit: event.target.value as CounterLine["unit"] })}>
                              {UNITS.map((unit) => (
                                <option key={unit.value} value={unit.value}>
                                  {unit.one}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label>
                          <span>Rate ₹</span>
                          <input
                            className="wa-rate"
                            aria-label={`Rate for one ${line.name}, in rupees`}
                            inputMode="decimal"
                            value={line.rate ?? (usual?.ratePaise ? String(usual.ratePaise / 100) : "")}
                            maxLength={12}
                            autoComplete="off"
                            enterKeyHint="next"
                            onFocus={(event) => event.target.select()}
                            onChange={(event) => changeLine(line.key, { rate: event.target.value })}
                            // left empty, it goes back to the shop's usual rate
                            onBlur={() => line.rate != null && !line.rate.trim() && changeLine(line.key, { rate: null, keep: false })}
                            onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), itemBox.current?.focus())}
                          />
                        </label>
                        {item?.gstRatePercent == null && (
                          <label>
                            <span>GST</span>
                            <select aria-label={`GST rate of ${line.name}`} value={gst == null ? "" : String(gst)} onChange={(event) => changeLine(line.key, { gst: event.target.value })}>
                              <option value="">Choose</option>
                              {GST_RATES.map((rate) => (
                                <option key={rate} value={rate}>
                                  {rate}%
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <span className="wa-bill-amount" title={quantity ? countWords(quantity, item?.unit ?? line.unit) : undefined}>
                          {formatPrice(quantity * ratePaise)}
                        </span>
                        <button type="button" className="icon-button" aria-label={`Take ${line.name} off the bill`} onClick={() => change({ lines: draft.lines.filter((row) => row.key !== line.key) })}>
                          <Trash2 size={18} />
                        </button>
                      </div>
                      {problem && (asked || (quantity > 0 && ratePaise > 0)) && <p className="wa-bill-problem">{problem}</p>}
                      {differs && shop && item && (
                        <label className="wa-keep">
                          <input type="checkbox" checked={line.keep} onChange={(event) => changeLine(line.key, { keep: event.target.checked })} />
                          Keep this rate for {shop.name}
                        </label>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            <Picker inputRef={itemBox} label={now.lines.length ? "Next item" : "Items"} placeholder="Name or short code, or scan" find={findItems} autoFocus={Boolean(start && !draft.lines.length)} empty="No item with that code." />
            {!now.lines.length && <p className="muted">Type a few letters, press Enter, type how many, press Enter again for the next one.</p>}
          </section>
        </div>

        <section className="panel wa-counter-side" aria-label="Total and payment">
          <dl className="wa-sums">
            <div>
              <dt>
                {now.lines.length} {now.lines.length === 1 ? "item" : "items"}
              </dt>
              <dd>{formatPrice(sums.subtotalPaise)}</dd>
            </div>
            <div>
              <dt>
                <label htmlFor="wa-less">Less ₹</label>
              </dt>
              <dd>
                <input id="wa-less" inputMode="decimal" placeholder="0" value={draft.less} maxLength={12} autoComplete="off" onChange={(event) => change({ less: event.target.value })} />
              </dd>
            </div>
            {sums.roundPaise !== 0 && (
              <div>
                <dt>Round off</dt>
                <dd>
                  {sums.roundPaise < 0 ? "− " : "+ "}₹{(Math.abs(sums.roundPaise) / 100).toFixed(2)}
                </dd>
              </div>
            )}
            <div className="is-total">
              <dt>Total</dt>
              <dd>{formatPrice(sums.totalPaise)}</dd>
            </div>
          </dl>
          <fieldset className="wa-pay">
            <legend>How is it paid?</legend>
            {PAY_CHOICES.filter((way) => shop || way.value !== "udhaar").map((way) => (
              <label key={way.value}>
                <input type="radio" name="wa-pay" value={way.value} checked={draft.pay === way.value} onChange={() => change({ pay: way.value })} />
                {way.label}
              </label>
            ))}
          </fieldset>
          {draft.pay === "split" && (
            <div className="wa-parts">
              {PAY_WAYS.map((way) => (
                <label key={way.value}>
                  {way.label} ₹
                  <input inputMode="decimal" placeholder="0" value={draft.parts[way.value]} maxLength={12} autoComplete="off" onChange={(event) => change({ parts: { ...draft.parts, [way.value]: event.target.value } })} />
                </label>
              ))}
              <p>
                {now.udhaarPaise > 0 ? (
                  shop ? (
                    <>
                      <strong>{formatPrice(now.udhaarPaise)}</strong> goes on udhaar
                    </>
                  ) : (
                    <>{formatPrice(now.udhaarPaise)} is still to be paid</>
                  )
                ) : now.udhaarPaise < 0 ? (
                  <>{formatPrice(-now.udhaarPaise)} too much</>
                ) : (
                  "Paid in full"
                )}
              </p>
            </div>
          )}
          {shop && now.udhaarPaise > 0 && loaded && (
            <p className={now.udhaarPaise > room && !shop.allowNext ? "error-message" : "muted"}>
              {now.udhaarPaise > room && !shop.allowNext
                ? shop.creditLimitPaise
                  ? `Over the udhaar limit: ${formatPrice(Math.max(0, room))} is left. Take the rest now.`
                  : "This shop has no udhaar."
                : `It will owe ${formatPrice(owes + now.udhaarPaise)}, to be paid in ${shop.creditDays} days.`}
            </p>
          )}
          <label className="wa-tick">
            <input type="checkbox" checked={draft.sent} onChange={(event) => change({ sent: event.target.checked })} />
            We are sending the goods
          </label>
          {draft.sent && sums.totalPaise > EWAY_PAISE && <p className="notice">Goods worth more than ₹1,00,000 sent by road can need an e-way bill. Make it before they leave.</p>}
          <label className="wa-note">
            Note on the bill
            <input value={draft.note} maxLength={200} autoComplete="off" onChange={(event) => change({ note: event.target.value })} />
          </label>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <div className="wa-save">
            <button type="button" className="primary-button" onClick={save} disabled={!draft.lines.length}>
              Save bill{sums.totalPaise ? ` · ${formatPrice(sums.totalPaise)}` : ""}
            </button>
          </div>
          {draft.lines.length > 0 && (
            <div className="wa-aside">
              {clearing ? (
                <>
                  <span>Clear this bill?</span>
                  <button type="button" className="link-button is-danger" onClick={() => (setDraft(newDraft()), setClearing(false), setError(""), setAsked(false))}>
                    Yes, clear it
                  </button>
                  <button type="button" className="link-button" onClick={() => setClearing(false)}>
                    No
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="link-button" onClick={hold}>
                    <PauseCircle size={16} aria-hidden="true" /> Put on hold
                  </button>
                  <button type="button" className="link-button" onClick={() => setClearing(true)}>
                    Clear
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      </fieldset>
      {waiting && (
        <div className="wa-waiting" role="status">
          {waiting.tries ? (
            <>
              <WifiOff size={20} aria-hidden="true" />
              <span>
                <strong>No internet.</strong> This bill is safe on this device and saves by itself when the net is back. Keep this page open. Tried {waiting.tries} {waiting.tries === 1 ? "time" : "times"}.
              </span>
              <button type="button" className="secondary-button" onClick={() => setDraft((before) => ({ ...before, waiting: undefined }))}>
                Go back to the bill
              </button>
            </>
          ) : (
            <span>Saving…</span>
          )}
        </div>
      )}
    </div>
  );
}
