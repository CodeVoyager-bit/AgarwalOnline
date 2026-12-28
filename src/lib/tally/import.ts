import { columnsOf, isBlank, parseDay, parsePaise, tidy, type Row, type TallySheet } from "./sheets";

/* Turning a bank's or Excel's columns into a sheet's own. Plain functions, for the browser and tests. */

/** Which column of the file fills each of the sheet's; "side" is a bank's own Dr/Cr column. */
export type ColumnMap = Record<string, number>;
const plain = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]/g, "");

function mapHeader(header: string[], sheet: TallySheet): ColumnMap {
  const names = header.map(plain);
  const map: ColumnMap = {};
  const taken = new Set<number>();
  const take = (key: string, index: number) => {
    if (index < 0 || key in map) return;
    map[key] = index;
    taken.add(index);
  };
  const find = (test: (name: string) => boolean) => names.findIndex((name, index) => Boolean(name) && !taken.has(index) && test(name));
  const columns = columnsOf(sheet).filter((column) => !(sheet.layout === "bank" && column.key === "note"));
  // the same heading as last time, then the same words, then a heading that has them in it
  for (const { key } of columns) if (sheet.heads[key]) take(key, find((name) => name === plain(sheet.heads[key])));
  for (const { key, label, also = [] } of columns) take(key, find((name) => name === plain(label) || also.includes(name)));
  for (const { key, label, also = [] } of columns)
    take(key, find((name) => [plain(label), ...also].some((word) => word.length > 3 && name.includes(word))));
  if (sheet.layout === "bank") {
    // one amount column, with a Dr or Cr beside it or a minus sign
    if (!("out" in map) && !("in" in map)) {
      const amount = find((name) => name.includes("amount") || name === "amt");
      if (amount >= 0) [map.out, map.in] = [amount, amount];
    }
    if (map.out === map.in) take("side", find((name) => /^(drcr|crdr|type|transactiontype|txntype)$/.test(name)));
  }
  return map;
}
/** The heading row, somewhere under the bank's name and address, and which column is which. */
export function findColumns(table: string[][], sheet: TallySheet): { header: number; map: ColumnMap } {
  let best = { header: 0, map: {} as ColumnMap };
  table.slice(0, 60).forEach((row, header) => {
    const map = mapHeader(row, sheet);
    if (Object.keys(map).length > Object.keys(best.map).length) best = { header, map };
  });
  return best;
}

/** The file's rows as the sheet's, and how many lines had nothing to use (a bank's opening balance, page totals). */
export function rowsFrom(table: string[][], header: number, map: ColumnMap, sheet: TallySheet): { rows: Row[]; left: number } {
  const columns = columnsOf(sheet).filter((column) => column.key in map);
  const rows: Row[] = [];
  let left = 0;
  let near: string | undefined;
  for (const line of table.slice(header + 1)) {
    const row: Row = {};
    for (const { key, kind } of columns) {
      const text = tidy(kind, line[map[key]] ?? "", near);
      if (text) row[key] = text;
    }
    if (sheet.layout === "bank") {
      if (map.out === map.in) {
        const written = line[map.out] ?? "";
        const out = "side" in map ? /^\s*(d|w)/i.test(line[map.side] ?? "") : /^\s*-|dr\.?\s*$/i.test(written);
        const paise = parsePaise(written);
        delete row.out;
        delete row.in;
        if (paise) row[out ? "out" : "in"] = tidy("money", String(Math.abs(paise) / 100));
      }
      for (const key of ["out", "in"]) if (!parsePaise(row[key])) delete row[key];
      if (!parseDay(row.date ?? "") || !(row.out || row.in)) {
        left += 1;
        continue;
      }
    }
    near = parseDay(row.date ?? "") ?? near;
    if (isBlank(row)) left += 1;
    else rows.push(row);
  }
  return { rows, left };
}
