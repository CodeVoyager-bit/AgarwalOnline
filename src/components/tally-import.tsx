"use client";
import { useMemo, useState, useTransition } from "react";
import { FileSpreadsheet } from "lucide-react";
import { readTable, readTextTable } from "@/lib/read-table";
import { addRowsAction } from "@/lib/tally/actions";
import type { SavedRow } from "@/lib/tally/book";
import { findColumns, rowsFrom, type ColumnMap } from "@/lib/tally/import";
import { columnsOf, type Row, type TallySheet } from "@/lib/tally/sheets";
import { CONNECTION_ERROR } from "./safe-action";

/** A bank statement or any Excel file into the sheet: choose it, check which column is which, add the rows. */
export function TallyImport({
  sheet,
  complete,
  onAdded,
  onClose,
}: {
  sheet: TallySheet;
  /** Fills in what a row can know by itself, like a ledger used before. */
  complete: (cells: Row) => Row;
  onAdded: (rows: SavedRow[], skipped: number, left: number) => void;
  onClose: () => void;
}) {
  const bank = sheet.layout === "bank";
  const [file, setFile] = useState<{ name: string; table: string[][]; header: number } | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const columns = columnsOf(sheet).filter((column) => !(bank && column.key === "note"));
  const found = useMemo(() => (file ? rowsFrom(file.table, file.header, map, sheet) : { rows: [], left: 0 }), [file, map, sheet]);

  const take = (name: string, table: string[][]) => {
    const { header, map: matched } = findColumns(table, sheet);
    setFile({ name, table, header });
    setMap(matched);
    setError(table.length ? "" : "There are no rows in that.");
  };
  const choose = async (chosen?: File) => {
    if (!chosen) return;
    setError("");
    try {
      if (chosen.size > 15_000_000) throw Error("That file is over 15 MB. Choose a shorter period.");
      take(chosen.name, await readTable(new Uint8Array(await chosen.arrayBuffer())));
    } catch (problem) {
      setFile(null);
      setError(problem instanceof Error && /^(This|That)/.test(problem.message) ? problem.message : "This file couldn’t be read. Save it as Excel (.xlsx) or CSV and try again.");
    }
  };
  const add = () =>
    start(async () => {
      if (!file) return;
      const heads = Object.fromEntries(Object.entries(map).flatMap(([key, index]) => (file.table[file.header][index] ? [[key, file.table[file.header][index].slice(0, 200)]] : [])));
      const result = await addRowsAction(sheet.id, { rows: found.rows.map(complete), heads }).catch(() => ({ error: CONNECTION_ERROR, rows: undefined, skipped: 0 }));
      if (result.rows) onAdded(result.rows, result.skipped ?? 0, found.left);
      else setError(result.error ?? CONNECTION_ERROR);
    });

  const pick = (key: string, label: string) => (
    <label key={key}>
      {label}
      <select
        value={map[key] ?? ""}
        onChange={({ target }) => {
          const others = Object.fromEntries(Object.entries(map).filter(([other]) => other !== key));
          setMap(target.value ? { ...others, [key]: Number(target.value) } : others);
        }}
      >
        <option value="">Not in the file</option>
        {file!.table[file!.header].map((heading, index) => (
          <option key={index} value={index}>
            {heading || `Column ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section className="panel tally-import" aria-label={bank ? "Add a bank statement" : "Add from Excel"}>
      <div className="tally-import-from">
        <label className="stock-import-file">
          <FileSpreadsheet size={18} aria-hidden="true" />
          <span>{file?.name ?? (bank ? "Choose the statement (Excel or CSV)" : "Choose an Excel or CSV file")}</span>
          <input type="file" accept=".xlsx,.xls,.csv,.tsv,.txt" className="sr-only" onChange={(event) => void choose(event.target.files?.[0])} />
        </label>
        <label>
          <span className="sr-only">Or paste the rows, with their headings</span>
          <textarea
            rows={1}
            value=""
            placeholder="Or paste the rows here, with their headings"
            onChange={() => undefined}
            onPaste={(event) => {
              event.preventDefault();
              take("Pasted rows", readTextTable(event.clipboardData.getData("text/plain")));
            }}
          />
        </label>
        <button type="button" className="text-button" onClick={onClose}>
          Close
        </button>
      </div>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {file && file.table.length > 0 && (
        <>
          <h3>Which column is which</h3>
          <div className="tally-import-map">
            {columns.map((column) => pick(column.key, column.label))}
            {bank && map.out !== undefined && map.out === map.in && pick("side", "Dr or Cr")}
          </div>
          {found.rows.length > 0 ? (
            <div className="table-scroll">
              <table>
                <caption className="sr-only">The first rows, as they will be added</caption>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key} scope="col">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {found.rows.slice(0, 4).map((row, index) => (
                    <tr key={index}>
                      {columns.map((column) => (
                        <td key={column.key}>{complete(row)[column.key]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">{bank ? "No rows yet: choose the columns with the date and the amounts." : "No rows yet: choose the columns above."}</p>
          )}
          <button type="button" className="primary-button" disabled={pending || !found.rows.length} aria-busy={pending} onClick={add}>
            {pending ? "Please wait…" : `Add ${found.rows.length.toLocaleString("en-IN")} ${found.rows.length === 1 ? "row" : "rows"}`}
          </button>
        </>
      )}
    </section>
  );
}
