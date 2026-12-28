import Link from "next/link";
import { formatIst, formatPrice } from "@/lib/display";
import { KHATA_WORDS } from "@/lib/wholesale/khata";
import type { KhataRow } from "@/lib/wholesale/khata-service";
import { payWayLabel } from "@/lib/wholesale/words";

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

/**
 * A shop's khata, newest entry first, with what it owed after each one: the same list for staff and for the shop.
 * `numbers` are the bills' own numbers by id, `billHref` where one opens.
 */
export function KhataLines({ entries, numbers, billHref, staff = false }: { entries: KhataRow[]; numbers: Record<string, string>; billHref: string; staff?: boolean }) {
  // what was owed after each entry: the sum of the entries up to it
  const rows = entries.map((entry, index) => ({ ...entry, owed: entries.slice(0, index + 1).reduce((sum, row) => sum + row.amountPaise, 0) }));
  return (
    <ul className="ws-khata-lines">
      {rows.toReversed().map((entry) => {
        const number = entry.billId ? numbers[entry.billId] : undefined;
        return (
          <li key={entry.id}>
            <span>
              <strong>
                {KHATA_WORDS[entry.kind]}
                {number && (
                  <>
                    {" "}
                    <Link href={`${billHref}/${entry.billId}`}>{number}</Link>
                  </>
                )}
              </strong>
              <small>
                {[formatIst(entry.at, DAY), entry.method && payWayLabel(entry.method), entry.note, entry.amountPaise > 0 && entry.dueAt && `pay by ${formatIst(entry.dueAt, DAY)}`, staff && entry.byName]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
            <span className="ws-khata-amount">
              <strong className={entry.amountPaise < 0 ? "is-paid" : undefined}>
                {entry.amountPaise < 0 ? "− " : "+ "}
                {formatPrice(Math.abs(entry.amountPaise))}
              </strong>
              <small>{entry.owed > 0 ? `${staff ? "owes" : "you owe"} ${formatPrice(entry.owed)}` : entry.owed < 0 ? `${formatPrice(-entry.owed)} in advance` : "clear"}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
