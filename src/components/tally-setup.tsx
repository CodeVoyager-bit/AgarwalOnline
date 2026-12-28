"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { saveSheetAction } from "@/lib/tally/actions";
import { allColumns, columnsOf, type RateLedgers, type SimpleLine, type TallySheet } from "@/lib/tally/sheets";
import { GST_RATES } from "@/lib/tax/gst";
import { CONNECTION_ERROR } from "./safe-action";

const TYPES = ["Payment", "Receipt", "Contra", "Journal", "Sales", "Purchase", "Credit Note", "Debit Note"];
const DIRECTIONS = {
  purchase: "Purchases: goods come in from a supplier",
  sales: "Sales: goods go out to a customer",
  "sales-return": "Sales returns: a customer sends goods back",
  "purchase-return": "Purchase returns: goods go back to a supplier",
} as const;

/** How one sheet works: its ledgers, its voucher type, and the columns it has. Nothing typed is lost when saving fails. */
export function TallySetup({ sheet: saved, ledgers }: { sheet: TallySheet; ledgers: string[] }) {
  const [sheet, setSheet] = useState(saved);
  const [state, setState] = useState<{ error?: string; success?: string }>({});
  const [pending, start] = useTransition();
  /** Changes some fields; each part below only offers the fields its own kind of sheet has. */
  const set = (change: object) => {
    setState({});
    setSheet((now) => ({ ...now, ...change }) as TallySheet);
  };
  const ledger = (label: string, value: string, change: (name: string) => void, more?: { hint?: string; bare?: boolean; placeholder?: string }) => (
    <label key={label}>
      <span className={more?.bare ? "sr-only" : undefined}>
        {label} {more?.hint && <small>{more.hint}</small>}
      </span>
      <input value={value} onChange={(event) => change(event.target.value)} list="setup-ledgers" maxLength={100} autoComplete="off" spellCheck={false} placeholder={more?.placeholder} />
    </label>
  );
  const type = (label: string, value: string, change: (name: string) => void) => (
    <label key={label}>
      {label}
      <input value={value} onChange={(event) => change(event.target.value)} list="setup-types" maxLength={60} autoComplete="off" spellCheck={false} />
    </label>
  );
  const optional = allColumns(sheet).filter((column) => column.optional);
  const save = () =>
    start(async () => {
      setState(await saveSheetAction(sheet).catch(() => ({ error: CONNECTION_ERROR })));
    });

  return (
    <form
      className="form-stack tally-setup"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="staff-form-grid">
        <label>
          Name in the menu
          <input value={sheet.name} onChange={(event) => set({ name: event.target.value })} maxLength={40} autoComplete="off" />
        </label>
        {sheet.layout !== "bank" && type("Voucher type in Tally", sheet.voucherType, (voucherType) => set({ voucherType }))}
        {sheet.layout === "bank" && ledger("This account’s ledger in Tally", sheet.ledger, (name) => set({ ledger: name }))}
      </div>

      {sheet.layout === "bank" && (
        <>
          <fieldset className="staff-form-grid tally-thirds">
            <legend>Voucher types</legend>
            {type("Money paid out", sheet.paid, (paid) => set({ paid }))}
            {type("Money received", sheet.received, (received) => set({ received }))}
            {type("Between your own bank and cash", sheet.moved, (moved) => set({ moved }))}
          </fieldset>
          <fieldset className="tally-lines">
            <legend>Always the same ledger</legend>
            <p className="muted">When a line’s details have these words, it gets this ledger without asking. Other lines are suggested from what you chose before.</p>
            {sheet.rules.map((rule, index) => {
              const change = (more: object) => set({ rules: sheet.rules.with(index, { ...rule, ...more }) });
              return (
                <div key={index} className="tally-line is-rule">
                  <label>
                    <span className="sr-only">Words in the details, rule {index + 1}</span>
                    <input value={rule.words} onChange={(event) => change({ words: event.target.value })} placeholder="Words, like SMS CHARGES" maxLength={80} autoComplete="off" />
                  </label>
                  {ledger(`Ledger for rule ${index + 1}`, rule.ledger, (name) => change({ ledger: name }), { bare: true, placeholder: "Ledger, like Bank Charges" })}
                  <button type="button" className="icon-button" onClick={() => set({ rules: sheet.rules.toSpliced(index, 1) })} aria-label={`Remove rule ${index + 1}`}>
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            <button type="button" className="secondary-button compact-button" onClick={() => set({ rules: [...sheet.rules, { words: "", ledger: "" }] })}>
              <Plus size={16} aria-hidden="true" /> Add a rule
            </button>
          </fieldset>
        </>
      )}

      {sheet.layout === "bill" && (
        <>
          <label>
            What it is
            <select value={sheet.direction} onChange={(event) => set({ direction: event.target.value })}>
              {Object.entries(DIRECTIONS).map(([key, words]) => (
                <option key={key} value={key}>
                  {words}
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={sheet.stock} onChange={(event) => set({ stock: event.target.checked })} />
            <span>
              Item by item, so Tally’s stock changes too <small>Off: one row for each GST rate, with no items</small>
            </span>
          </label>
          <fieldset className="tally-lines">
            <legend>Ledgers for each GST rate</legend>
            <p className="muted">Only the rates you use. IGST is for bills from or to another state.</p>
            <div className="tally-rates">
              {["GST", sheet.direction.includes("purchase") ? "Purchases" : "Sales", "CGST", "SGST", "IGST"].map((head) => (
                <b key={head} aria-hidden="true">
                  {head}
                </b>
              ))}
              {GST_RATES.map((rate) => {
                const key = `${rate}` as const;
                const field = (name: keyof RateLedgers, label: string) =>
                  ledger(`${label} at ${rate}%`, sheet.rates[key][name], (value) => set({ rates: { ...sheet.rates, [key]: { ...sheet.rates[key], [name]: value } } }), { bare: true, placeholder: label });
                return (
                  <div key={rate} className="tally-rate-row">
                    <span>{rate}%</span>
                    {field("goods", sheet.direction.includes("purchase") ? "Purchases" : "Sales")}
                    {rate > 0 && [field("cgst", "CGST"), field("sgst", "SGST"), field("igst", "IGST")]}
                  </div>
                );
              })}
            </div>
          </fieldset>
          {ledger("Round off", sheet.roundOff, (roundOff) => set({ roundOff }), { hint: "For the paise between the items and the bill’s total" })}
        </>
      )}

      {sheet.layout === "simple" && (
        <fieldset className="tally-lines">
          <legend>What each row enters in Tally</legend>
          <p className="muted">A ledger left blank becomes a column to choose it in. Amounts you type become columns; the rest are worked out.</p>
          {sheet.lines.map((line, index) => {
            const change = (more: Partial<SimpleLine>) => set({ lines: sheet.lines.with(index, { ...line, ...more }) });
            return (
              <div key={line.key} className="tally-line">
                <label>
                  <span className="sr-only">Side of line {index + 1}</span>
                  <select value={line.side} onChange={(event) => change({ side: event.target.value as SimpleLine["side"] })}>
                    <option value="dr">Debit</option>
                    <option value="cr">Credit</option>
                  </select>
                </label>
                {ledger(`Ledger of line ${index + 1}`, line.ledger, (name) => change({ ledger: name }), { bare: true, placeholder: "Choose in each row" })}
                <label>
                  <span className="sr-only">Column name of line {index + 1}</span>
                  <input value={line.label} onChange={(event) => change({ label: event.target.value })} placeholder="Column name" maxLength={40} autoComplete="off" />
                </label>
                <label>
                  <span className="sr-only">Amount of line {index + 1}</span>
                  <select
                    value={line.amount === "gst" ? `gst${line.rate}` : line.amount}
                    onChange={({ target }) => change(target.value.startsWith("gst") ? { amount: "gst", rate: Number(target.value.slice(3)) as SimpleLine["rate"] } : { amount: target.value as "typed" | "balance" })}
                  >
                    <option value="typed">I type it</option>
                    <option value="balance">What is left over</option>
                    {GST_RATES.filter(Boolean).map((rate) => (
                      <option key={rate} value={`gst${rate}`}>
                        CGST or SGST {rate / 2}% inside it
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="icon-button" onClick={() => set({ lines: sheet.lines.toSpliced(index, 1) })} aria-label={`Remove line ${index + 1}`}>
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="secondary-button compact-button"
            onClick={() => {
              const key = `x${Math.max(0, ...sheet.lines.map((line) => Number(/^x(\d+)$/.exec(line.key)?.[1] ?? 0))) + 1}`;
              set({ lines: [...sheet.lines, { key, side: "cr", ledger: "", label: "", amount: "typed", rate: 18 }] });
            }}
          >
            <Plus size={16} aria-hidden="true" /> Add a line
          </button>
        </fieldset>
      )}

      <div className="staff-form-grid">
        <label>
          Narration <small>Goes with every entry from this sheet. Optional</small>
          <input value={sheet.note} onChange={(event) => set({ note: event.target.value })} maxLength={200} autoComplete="off" />
        </label>
      </div>
      <fieldset className="tally-lines">
        <legend>Columns</legend>
        <p className="tally-columns">
          {columnsOf(sheet).map((column) => (
            <span key={column.key}>{column.label}</span>
          ))}
        </p>
        <div className="tally-optional">
          {optional.map((column) => (
            <label key={column.key} className="checkbox-label">
              <input
                type="checkbox"
                checked={!sheet.hidden.includes(column.key)}
                onChange={(event) => set({ hidden: event.target.checked ? sheet.hidden.filter((key) => key !== column.key) : [...sheet.hidden, column.key] })}
              />
              <span>{column.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <datalist id="setup-ledgers">
        {ledgers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="setup-types">
        {TYPES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {state.error && (
        <p role="alert" className="error-message">
          {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="success-message">
          {state.success} <Link href={`/sheets/${sheet.id}`}>Open the sheet</Link>
        </p>
      )}
      <button className="primary-button" disabled={pending} aria-busy={pending}>
        {pending ? "Please wait…" : "Save setup"}
      </button>
    </form>
  );
}
