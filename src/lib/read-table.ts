import { parseCsv } from "./inventory/csv";

/*
 * Reads the first sheet of an Excel workbook (.xlsx), or a CSV, tab-separated or web-page table, into rows of
 * text, on the device and without a library. The other half of xlsx.ts, which writes workbooks.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const unescapeXml = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, code, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : code ? String.fromCodePoint(+code) : (ENTITIES[name] ?? all),
  );

/** The files inside a zip, by name, unpacked when asked for. */
function unzip(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the list of files is at the end, after which only a short comment may follow
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw Error("This Excel file is damaged. Open it in Excel, save it again and try that copy.");
  const files = new Map<string, () => Promise<string>>();
  for (let at = view.getUint32(end + 16, true), left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    const [method, size, nameLength, extra, comment, start] = [
      view.getUint16(at + 10, true),
      view.getUint32(at + 20, true),
      view.getUint16(at + 28, true),
      view.getUint16(at + 30, true),
      view.getUint16(at + 32, true),
      view.getUint32(at + 42, true),
    ];
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const packed = new Blob([bytes.subarray(from, from + size)]);
      return new Response(method ? packed.stream().pipeThrough(new DecompressionStream("deflate-raw")) : packed).text();
    });
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

const tagText = (xml: string) => unescapeXml([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((match) => match[1]).join(""));
async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<string[][]> {
  const files = unzip(bytes);
  const read = (name: string) => files.get(name)?.() ?? Promise.resolve("");
  const [workbook, links, strings] = await Promise.all([read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("xl/sharedStrings.xml")]);
  const id = /<(?:\w+:)?sheet\s[^>]*?r:id="([^"]+)"/.exec(workbook)?.[1];
  const target = [...links.matchAll(/<Relationship\s[^>]*>/g)].map(([tag]) => tag).find((tag) => tag.includes(`Id="${id}"`));
  const path = /Target="([^"]+)"/.exec(target ?? "")?.[1] ?? "worksheets/sheet1.xml";
  const sheet = await read(path.startsWith("/") ? path.slice(1) : `xl/${path}`);
  const shared = [...strings.matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((match) => tagText(match[1]));
  const rows: string[][] = [];
  for (const [, body] of sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row: string[] = [];
    for (const [, attributes, inside = ""] of body.matchAll(/<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const letters = /\sr="([A-Z]+)/.exec(attributes)?.[1];
      const column = letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : row.length;
      const type = /\st="(\w+)"/.exec(attributes)?.[1];
      const value = unescapeXml(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inside)?.[1] ?? "");
      row[column] = type === "s" ? (shared[+value] ?? "") : type === "inlineStr" ? tagText(inside) : value;
    }
    rows.push(Array.from(row, (cell) => cell ?? ""));
  }
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

/** The words in a file, whichever encoding it was saved in: Tally writes UTF-16, Excel's CSVs can be old Windows. */
export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // UTF-16 without its mark: every other byte of plain English is zero
  if (bytes.length > 3 && !bytes[1] && !bytes[3]) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Text with rows and columns: whichever separator splits the most of its first lines. */
export function readTextTable(text: string): string[][] {
  // some banks' ".xls" is a web page with a table in it
  if (/^\s*</.test(text) && /<table/i.test(text) && typeof DOMParser !== "undefined")
    return [...new DOMParser().parseFromString(text, "text/html").querySelectorAll("tr")]
      .map((row) => [...row.children].map((cell) => cell.textContent?.replace(/\s+/g, " ").trim() ?? ""))
      .filter((row) => row.some(Boolean));
  const start = text.split("\n", 40).join("\n");
  const separator = ["\t", ",", ";", "|"].map((mark) => [mark, start.split(mark).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return parseCsv(text, separator);
}

export async function readTable(bytes: Uint8Array<ArrayBuffer>): Promise<string[][]> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw Error("This is an old Excel file (.xls). Open it in Excel, save it as an Excel Workbook (.xlsx) and choose that copy, or copy its rows and paste them.");
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw Error("This is a PDF. Download the statement as Excel or CSV from your bank’s website instead.");
  return readTextTable(decodeText(bytes));
}
