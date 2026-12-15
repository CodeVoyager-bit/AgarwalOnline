import Link from "next/link";
import type { AuditRow } from "@/lib/audit-details";
import type { AuditRecord } from "@/lib/audit-records";

/** The record or person an entry names: its name opening its page, and what kind of thing it is. */
export function RecordName({ record, fallback }: { record?: AuditRecord; fallback?: string }) {
  if (!record) return fallback ? <code>{fallback}</code> : <>—</>;
  return (
    <span className="audit-record">
      {record.href ? <Link href={record.href}>{record.name}</Link> : <strong>{record.name}</strong>}
      <small>{record.kind}</small>
    </span>
  );
}

/** A value in words, opening the record it names when it names one. */
export function Linked({ text, href }: { text?: string; href?: string }) {
  if (text === undefined) return <>—</>;
  return href ? <Link href={href}>{text}</Link> : <>{text}</>;
}

/** One line of an entry: a fact, or the old value struck through → the new one in bold. */
export function ChangeText({ row }: { row: AuditRow }) {
  if (row.value !== undefined) return <Linked text={row.value} href={row.links?.value} />;
  return (
    <>
      {row.before !== undefined && (
        <del>
          <span className="sr-only">was </span>
          <Linked text={row.before} href={row.links?.before} />
        </del>
      )}
      {row.before !== undefined && row.after !== undefined && <span aria-hidden="true"> → </span>}
      {row.after !== undefined && (
        <ins>
          <span className="sr-only">{row.before !== undefined ? "now " : ""}</span>
          <Linked text={row.after} href={row.links?.after} />
        </ins>
      )}
    </>
  );
}
