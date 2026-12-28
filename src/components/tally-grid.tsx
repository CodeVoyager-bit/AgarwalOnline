"use client";
import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, FileUp, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { formatPrice } from "@/lib/display";
import { parseCsv } from "@/lib/inventory/csv";
import { saveRowsAction } from "@/lib/tally/actions";
import type { OpenSheet, SavedRow } from "@/lib/tally/book";
import { checkSheet, columnsOf, detailsKey, isBlank, lineAmount, parseDay, showDay, suggestLedger, tidy, type Row, type SheetColumn } from "@/lib/tally/sheets";
import { CONNECTION_ERROR } from "./safe-action";
import { TallyImport } from "./tally-import";

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
/** There are always a few empty rows to type in at the end. */
function withRoom(rows: SavedRow[]): SavedRow[] {
  let used = rows.length;
  while (used && isBlank(rows[used - 1].cells)) used -= 1;
  const room = Math.max(used + 5, 12) - rows.length;
  const last = rows.at(-1)?.at ?? 0;
  return room > 0 ? [...rows, ...Array.from({ length: room }, (_, index) => ({ id: newId(), at: last + index + 1, cells: {} }))] : rows;
}
const without = (cells: Row, ...keys: string[]): Row => Object.fromEntries(Object.entries(cells).filter(([key]) => !keys.includes(key)));
const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
/**
 * A sheet's rows as they are on this device, and what of them still has to be saved. Kept outside the page: Back can
 * show a page as the browser first got it, without what was typed since, and a save may still be on its way.
 */
type Desk = { readAt: number; rows: SavedRow[]; changed: Set<string>; gone: Set<string>; busy: boolean; timer?: ReturnType<typeof setTimeout> };
const desks = new Map<string, Desk>();
function deskFor(book: OpenSheet): Desk {
  const kept = desks.get(book.sheet.id);
  if (kept && (kept.readAt === book.readAt || kept.busy || kept.changed.size + kept.gone.size)) return kept;
  const desk: Desk = { readAt: book.readAt, rows: withRoom(book.rows), changed: new Set(), gone: new Set(), busy: false };
  if (typeof window !== "undefined") desks.set(book.sheet.id, desk);
  return desk;
}
type SaveState = { kind: "saved" | "saving" | "typing" } | { kind: "error"; text: string };

/**
 * A sheet as a spreadsheet: type, or paste cells from Excel. Enter moves on as it does in Tally, the arrows change
 * row, and every row says whether it is ready or what it still needs. Changes save by themselves.
 */
export function TallyGrid({ book, today }: { book: OpenSheet; today: string }) {
  const { sheet } = book;
  const columns = useMemo(() => columnsOf(sheet), [sheet]);
  const [opened] = useState(() => deskFor(book));
  const desk = useRef(opened);
  const [rows, setRows] = useState(opened.rows);
  const [state, setState] = useState<SaveState>(() => ({ kind: opened.busy || opened.changed.size + opened.gone.size ? "saving" : "saved" }));
  const [adding, setAdding] = useState(false);
  const [only, setOnly] = useState<Set<string> | null>(null);
  const [note, setNote] = useState("");
  const [deleted, setDeleted] = useState<{ row: SavedRow; place: number } | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const [before] = useState(() => new Map(book.before));
  const [itemGst] = useState(() => new Map(book.itemGst));
  const [cash, given] = useMemo(() => [new Set(book.cash), new Set(book.given)], [book]);
  const known = useMemo(
    () => ({
      ledger: book.listed.ledgers ? new Set(book.ledgers.map((name) => name.toLowerCase())) : null,
      item: book.listed.items ? new Set(book.items.map((name) => name.toLowerCase())) : null,
    }),
    [book],
  );

  // ---------- saving ----------
  const save = useCallback(async () => {
    const queue = desk.current;
    if (queue.busy || !(queue.changed.size + queue.gone.size)) return;
    queue.busy = true;
    const [ids, remove] = [new Set(queue.changed), [...queue.gone]];
    queue.changed.clear();
    queue.gone.clear();
    setState({ kind: "saving" });
    const set = queue.rows.filter((row) => ids.has(row.id));
    const { error } = await saveRowsAction(sheet.id, { set, remove }).catch(() => ({ error: CONNECTION_ERROR }));
    queue.busy = false;
    if (error) {
      // still to be saved: with the next change, or the button beside the message
      ids.forEach((id) => queue.changed.add(id));
      remove.forEach((id) => queue.gone.add(id));
      setState({ kind: "error", text: error });
    } else if (queue.changed.size + queue.gone.size) queue.timer = setTimeout(() => void saveAgain.current(), 0);
    else setState({ kind: "saved" });
  }, [sheet.id]);
  const saveAgain = useRef(save);
  /** Every change to the rows goes through here. */
  const put = useCallback(
    (next: SavedRow[], changed: Iterable<string>, gone: string[] = []) => {
      const queue = desk.current;
      for (const id of changed) {
        queue.changed.add(id);
        queue.gone.delete(id);
      }
      for (const id of gone) {
        queue.changed.delete(id);
        queue.gone.add(id);
      }
      queue.rows = withRoom(next);
      setRows(queue.rows);
      setState((now) => (now.kind === "saving" ? now : { kind: "typing" }));
      clearTimeout(queue.timer);
      queue.timer = setTimeout(() => void save(), 700);
    },
    [save],
  );
  useEffect(() => {
    const queue = desk.current;
    // opened again before the last visit's changes were saved: see them through
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      if (queue.busy) timer = setTimeout(settle, 200);
      else if (queue.changed.size + queue.gone.size) void save();
      else setState({ kind: "saved" });
    };
    timer = setTimeout(settle, 0);
    const leaving = (event: BeforeUnloadEvent) => {
      // a cell is kept on leaving it, and closing the tab doesn't count as that
      if (table.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      if (!queue.busy && !(queue.changed.size + queue.gone.size)) return;
      void save();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", leaving);
      // another page of the portal was opened: what was typed last goes along
      void save();
    };
  }, [save]);

  // ---------- what the grid fills in by itself ----------
  const complete = useCallback(
    (cells: Row): Row => {
      if (cells.item && !cells.gst) {
        const gst = itemGst.get(cells.item.toLowerCase());
        if (gst) return { ...cells, gst };
      }
      if (sheet.layout !== "bank" || !cells.details || (cells.ledger && !cells.guess)) return cells;
      const suggested = suggestLedger(cells.details, sheet.rules, before);
      return suggested ? { ...without(cells, "guess"), ledger: suggested.ledger, ...(suggested.guess ? { guess: "1" } : {}) } : cells;
    },
    [before, itemGst, sheet],
  );
  /** The ledger just chosen goes, as a suggestion, to every other row with the same details. */
  const learn = useCallback(
    (list: SavedRow[], cells: Row, changed: Set<string>) => {
      const key = sheet.layout === "bank" && cells.ledger && !cells.guess ? detailsKey(cells.details) : "";
      if (!key) return list;
      before.set(key, cells.ledger);
      return list.map((row) => {
        if ((row.cells.ledger && !row.cells.guess) || detailsKey(row.cells.details) !== key) return row;
        changed.add(row.id);
        return { ...row, cells: { ...row.cells, ledger: cells.ledger, guess: "1" } };
      });
    },
    [before, sheet.layout],
  );

  const dayAbove = useCallback(
    (place: number) => {
      for (let above = place - 1; above >= 0; above -= 1) {
        const day = parseDay(desk.current.rows[above].cells.date ?? "");
        if (day) return day;
      }
      return null;
    },
    [],
  );
  const placeOf = useCallback((id: string) => desk.current.rows.findIndex((row) => row.id === id), []);
  /** Keeps what was typed, and answers with how it is kept ("5" as "05-12-2026"). */
  const commit = useCallback(
    (id: string, column: SheetColumn, typed: string) => {
      const place = placeOf(id);
      const row = desk.current.rows[place];
      if (!row) return typed;
      const value = tidy(column.kind, typed, dayAbove(place) ?? today);
      if (value === (row.cells[column.key] ?? "")) return value;
      let cells: Row = { ...(column.key === "ledger" ? without(row.cells, "guess") : row.cells), [column.key]: value };
      if (column.key === "details" || column.key === "item") cells = complete(cells);
      if (cells.item && cells.gst) itemGst.set(cells.item.toLowerCase(), cells.gst);
      const changed = new Set([id]);
      let next = desk.current.rows.with(place, { ...row, cells });
      if (column.key === "ledger") next = learn(next, cells, changed);
      put(next, changed);
      return value;
    },
    [complete, dayAbove, itemGst, learn, placeOf, put, today],
  );
  const paste = useCallback(
    (id: string, column: SheetColumn, text: string) => {
      const start = placeOf(id);
      const from = columns.indexOf(column);
      const next = [...desk.current.rows];
      const changed = new Set<string>();
      parseCsv(text, "\t").forEach((line, offset) => {
        const place = start + offset;
        next[place] ??= { id: newId(), at: (next.at(-1)?.at ?? 0) + 1, cells: {} };
        const cells = { ...next[place].cells };
        line.forEach((cell, index) => {
          const into = columns[from + index];
          if (!into) return;
          cells[into.key] = tidy(into.kind, cell, dayAbove(place) ?? today);
          if (into.key === "ledger") delete cells.guess;
        });
        next[place] = { ...next[place], cells: complete(cells) };
        changed.add(next[place].id);
      });
      put(next, changed);
    },
    [columns, complete, dayAbove, placeOf, put, today],
  );
  const accept = useCallback(
    (ids?: Set<string>) => {
      const changed = new Set<string>();
      let next = desk.current.rows.map((row) => {
        if (!row.cells.guess || (ids && !ids.has(row.id))) return row;
        changed.add(row.id);
        return { ...row, cells: without(row.cells, "guess") };
      });
      if (ids) for (const row of next.filter((each) => ids.has(each.id))) next = learn(next, row.cells, changed);
      put(next, changed);
    },
    [learn, put],
  );

  // ---------- moving about ----------
  const focus = useCallback((place: number, index: number) => {
    const cell = table.current?.querySelector<HTMLElement>(`[data-cell="${place}:${index}"]`);
    cell?.focus();
    if (cell instanceof HTMLInputElement) cell.select();
  }, []);
  const keyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, id: string, index: number) => {
      const place = placeOf(id);
      const column = columns[index];
      const lists = column.kind === "ledger" || column.kind === "item" || column.kind === "place";
      const go = (to: number, at: number) => {
        event.preventDefault();
        // with only some rows shown, the next one is the next in sight
        const step = to < place ? -1 : 1;
        let row = to;
        while (row >= 0 && row < desk.current.rows.length && !table.current?.querySelector(`[data-cell="${row}:0"]`)) row += step;
        focus(row, at);
      };
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Enter") {
        // as in Tally, Enter on an empty date keeps the last one; on a bill it means one more line of the same bill
        const above = column.key === "date" && !event.currentTarget.value && !event.shiftKey && ["bank", "simple"].includes(sheet.layout) && dayAbove(place);
        const step = event.shiftKey ? -1 : 1;
        const to = index + step;
        if (to >= 0 && to < columns.length) go(place, to);
        else go(place + step, step > 0 ? 0 : columns.length - 1);
        // after the move: leaving the cell saves it as it was, empty
        if (above) commit(id, column, showDay(above));
      } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !lists && !event.altKey) go(place + (event.key === "ArrowDown" ? 1 : -1), index);
      else if (event.key.toLowerCase() === "d" && (event.ctrlKey || event.metaKey) && place > 0) {
        event.preventDefault();
        commit(id, column, desk.current.rows[place - 1].cells[column.key] ?? "");
      }
    },
    [columns, commit, dayAbove, focus, placeOf, sheet.layout],
  );
  const addBelow = useCallback(
    (id: string) => {
      const place = placeOf(id);
      const [here, after] = [desk.current.rows[place], desk.current.rows[place + 1]];
      const row: SavedRow = { id: newId(), at: after ? (here.at + after.at) / 2 : here.at + 1, cells: {} };
      put(desk.current.rows.toSpliced(place + 1, 0, row), []);
      setOnly((shown) => shown && new Set([...shown, row.id]));
      requestAnimationFrame(() => focus(place + 1, 0));
    },
    [focus, placeOf, put],
  );
  const remove = useCallback(
    (id: string) => {
      const place = placeOf(id);
      const row = desk.current.rows[place];
      setDeleted(isBlank(row.cells) ? null : { row, place });
      put(desk.current.rows.toSpliced(place, 1), [], [id]);
    },
    [placeOf, put],
  );
  const undo = () => {
    if (!deleted) return;
    put(desk.current.rows.toSpliced(deleted.place, 0, deleted.row), [deleted.row.id]);
    setDeleted(null);
  };

  // ---------- what each row says ----------
  const entries = useMemo(() => checkSheet(sheet, rows.map((row) => row.cells), cash, given), [sheet, rows, cash, given]);
  const ready = entries.filter((entry) => entry.voucher);
  const guesses = rows.filter((row) => row.cells.guess).length;
  const said = useMemo(() => {
    const all = new Map<number, RowState>();
    for (const entry of entries)
      entry.rows.forEach((place, offset) => {
        const own = entry.problems.filter((problem) => problem.row === offset);
        const cells = rows[place].cells;
        const line = sheet.layout === "bill" && !cells.amount ? lineAmount(cells) : null;
        all.set(place, {
          first: !offset,
          text: own[0]?.text ?? (entry.voucher && !offset ? `Ready: ${sheet.layout === "bank" ? entry.voucher.type : formatPrice(entry.totalPaise)}` : ""),
          tone: own.length ? (own[0].key ? "todo" : "setup") : "ready",
          wrong: own.flatMap((problem) => (problem.key && cells[problem.key] && !(cells.guess && problem.key === "ledger") ? [problem.key] : [])).join(" "),
          amount: line ? rupees(line) : "",
          total: sheet.layout === "bill" && !offset && !cells.total && entry.totalPaise ? rupees(entry.totalPaise) : "",
        });
      });
    return all;
  }, [entries, rows, sheet.layout]);
  const unfinished = new Set(entries.filter((entry) => !entry.voucher).flatMap((entry) => entry.rows.map((place) => rows[place].id)));
  const added = (more: SavedRow[], skipped: number, left: number) => {
    setAdding(false);
    // saved already; only drawn here
    desk.current.rows = withRoom([...desk.current.rows.filter((row) => !isBlank(row.cells)), ...more]);
    setRows(desk.current.rows);
    setNote(
      [
        `${more.length.toLocaleString("en-IN")} ${more.length === 1 ? "row" : "rows"} added.`,
        skipped && `${skipped.toLocaleString("en-IN")} already here, left out.`,
        left && `${left.toLocaleString("en-IN")} ${left === 1 ? "line" : "lines"} with no date or amount left out.`,
      ]
        .filter(Boolean)
        .join(" "),
    );
  };

  return (
    <div className="tally-sheet">
      <div className="tally-tools">
        <p role="status">
          <strong>{ready.length.toLocaleString("en-IN")}</strong> ready
          {ready.length > 0 && ` (${formatPrice(ready.reduce((sum, entry) => sum + entry.totalPaise, 0))})`}
          {entries.length > ready.length && (
            <>
              {" · "}
              <strong>{(entries.length - ready.length).toLocaleString("en-IN")}</strong> to finish
            </>
          )}
        </p>
        <span className={`tally-saved is-${state.kind}`} role={state.kind === "error" ? "alert" : "status"}>
          {state.kind === "error" ? state.text : { saved: "All changes saved", saving: "Saving…", typing: "Saving…" }[state.kind]}
          {state.kind === "error" && (
            <button type="button" className="text-button" onClick={() => void save()}>
              Try again
            </button>
          )}
        </span>
        <div className="tally-tool-buttons">
          {deleted && (
            <button type="button" className="secondary-button compact-button" onClick={undo}>
              Undo delete
            </button>
          )}
          {guesses > 0 && (
            <button type="button" className="secondary-button compact-button" onClick={() => accept()}>
              <Check size={16} aria-hidden="true" /> Accept {guesses.toLocaleString("en-IN")} suggested
            </button>
          )}
          {(only || unfinished.size > 0) && (
            <button type="button" className="secondary-button compact-button" aria-pressed={Boolean(only)} onClick={() => setOnly(only ? null : unfinished)}>
              {only ? "Show all rows" : "Show unfinished only"}
            </button>
          )}
          <button type="button" className="secondary-button compact-button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <FileUp size={16} aria-hidden="true" /> {sheet.layout === "bank" ? "Add a statement" : "Add from Excel"}
          </button>
          <Link className="secondary-button compact-button" href={`/sheets/${sheet.id}/setup`}>
            <SlidersHorizontal size={16} aria-hidden="true" /> Setup
          </Link>
        </div>
      </div>
      {adding && <TallyImport sheet={sheet} complete={complete} onAdded={added} onClose={() => setAdding(false)} />}
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      <div className="tally-scroll">
        <table ref={table} className="tally-grid">
          <caption className="sr-only">{sheet.name}: rows to type in</caption>
          <thead>
            <tr>
              <th scope="col" className="is-row">
                <span className="sr-only">Row</span>
              </th>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={`is-${column.kind} is-${column.key}`}>
                  {column.label}
                </th>
              ))}
              <th scope="col" className="is-status">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, place) =>
              only && !only.has(row.id) ? null : (
                <GridRow
                  key={row.id}
                  row={row}
                  number={place + 1}
                  columns={columns}
                  known={known}
                  setup={`/sheets/${sheet.id}/setup`}
                  {...(said.get(place) ?? NOTHING)}
                  commit={commit}
                  paste={paste}
                  keyDown={keyDown}
                  accept={accept}
                  addBelow={addBelow}
                  remove={remove}
                />
              ),
            )}
          </tbody>
        </table>
      </div>
      <datalist id="tally-ledgers">
        {book.ledgers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="tally-items">
        {book.items.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p className="tally-keys muted">
        <kbd>Enter</kbd> next cell · <kbd>↑</kbd> <kbd>↓</kbd> change row · <kbd>Ctrl</kbd> <kbd>D</kbd> copy the cell above · in Date, “5” is the 5th of the month · cells copied from Excel can be pasted
        {sheet.layout === "bill" && " · for another item on the same bill, leave its date, name and number blank"}
        {sheet.layout === "journal" && " · leave the date blank for the entry’s next line"}
      </p>
    </div>
  );
}

type RowState = { first: boolean; text: string; tone: "ready" | "todo" | "setup"; wrong: string; amount: string; total: string };
const NOTHING: RowState = { first: true, text: "", tone: "ready", wrong: "", amount: "", total: "" };
type Known = { ledger: Set<string> | null; item: Set<string> | null };

/** Redrawn only when its own cells or status change, so a sheet of a thousand rows still types quickly. */
const GridRow = memo(function GridRow({
  row,
  number,
  columns,
  known,
  setup,
  first,
  text,
  tone,
  wrong,
  amount,
  total,
  commit,
  paste,
  keyDown,
  accept,
  addBelow,
  remove,
}: RowState & {
  row: SavedRow;
  number: number;
  columns: SheetColumn[];
  known: Known;
  setup: string;
  commit: (id: string, column: SheetColumn, typed: string) => string;
  paste: (id: string, column: SheetColumn, text: string) => void;
  keyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, id: string, index: number) => void;
  accept: (ids: Set<string>) => void;
  addBelow: (id: string) => void;
  remove: (id: string) => void;
}) {
  const bad = wrong.split(" ");
  const guess = Boolean(row.cells.guess);
  return (
    <tr className={isBlank(row.cells) ? "is-blank" : first ? undefined : "is-more"}>
      <th scope="row" className="is-row">
        <span>{number}</span>
        <button type="button" onClick={() => addBelow(row.id)} aria-label={`Add a row under row ${number}`} title="Add a row below" tabIndex={-1}>
          <Plus size={14} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => remove(row.id)} aria-label={`Delete row ${number}`} title="Delete this row" tabIndex={-1}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </th>
      {columns.map((column, index) => {
        const value = row.cells[column.key] ?? "";
        const list = column.kind === "ledger" ? known.ledger : column.kind === "item" ? known.item : null;
        const unknown = Boolean(value && list && !list.has(value.toLowerCase()));
        return (
          <td key={column.key} data-label={column.label} className={`is-${column.kind} is-${column.key}${guess && column.key === "ledger" ? " is-guess" : ""}${unknown ? " is-unknown" : ""}`}>
            <Cell
              value={value}
              kind={column.kind}
              label={`${column.label}, row ${number}`}
              place={`${number - 1}:${index}`}
              hint={column.key === "amount" ? amount : column.key === "total" ? total : ""}
              title={unknown ? "This isn’t in the names brought over from Tally" : value || undefined}
              wrong={bad.includes(column.key)}
              commit={(typed) => commit(row.id, column, typed)}
              paste={(typed) => paste(row.id, column, typed)}
              keyDown={(event) => keyDown(event, row.id, index)}
            />
          </td>
        );
      })}
      <td className={`is-status is-${tone}`}>
        {guess ? (
          <button type="button" className="tally-accept" onClick={() => accept(new Set([row.id]))}>
            <Check size={14} aria-hidden="true" /> Accept<span className="sr-only"> the ledger suggested in row {number}</span>
          </button>
        ) : tone === "setup" && text ? (
          <Link href={setup}>{text}</Link>
        ) : (
          text
        )}
      </td>
    </tr>
  );
});

function Cell({
  value,
  kind,
  label,
  place,
  hint,
  title,
  wrong,
  commit,
  paste,
  keyDown,
}: {
  value: string;
  kind: SheetColumn["kind"];
  label: string;
  place: string;
  hint: string;
  title?: string;
  wrong: boolean;
  commit: (typed: string) => string;
  paste: (text: string) => void;
  keyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => void;
}) {
  // the browser keeps the text while it is typed; the sheet hears of it on leaving the cell
  const input = useRef<HTMLInputElement>(null);
  const drawn = useRef(value);
  useLayoutEffect(() => {
    if (drawn.current === value) return;
    drawn.current = value;
    if (input.current) input.current.value = value;
  }, [value]);
  const shared = { "aria-label": label, "aria-invalid": wrong || undefined, "data-cell": place, title, onKeyDown: keyDown };
  if (kind === "place")
    return (
      <select {...shared} value={value} onChange={(event) => commit(event.target.value)}>
        <option value="">Our state</option>
        <option value="Other state">Other state</option>
      </select>
    );
  return (
    <input
      {...shared}
      ref={input}
      defaultValue={value}
      placeholder={hint || undefined}
      maxLength={500}
      autoComplete="off"
      spellCheck={false}
      list={kind === "ledger" ? "tally-ledgers" : kind === "item" ? "tally-items" : undefined}
      inputMode={kind === "money" || kind === "number" || kind === "gst" ? "decimal" : undefined}
      onBlur={(event) => {
        event.target.value = commit(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.currentTarget.value = value;
        else keyDown(event);
      }}
      onPaste={(event) => {
        const copied = event.clipboardData.getData("text/plain");
        if (!/[\t\n]/.test(copied.trimEnd()) && !copied.includes("\t")) return;
        event.preventDefault();
        paste(copied);
      }}
    />
  );
}
