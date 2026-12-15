import Link from "next/link";
import { notFound } from "next/navigation";
import { isValidObjectId } from "mongoose";
import { ChevronRight } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { AuditLog } from "@/lib/db/models";
import { auditLabel } from "@/lib/audit-labels";
import { auditRecords } from "@/lib/audit-records";
import { auditDetailRefs, auditRows } from "@/lib/audit-details";
import { formatIst } from "@/lib/display";
import { PageHeading } from "@/components/page-heading";
import { DataTable } from "@/components/data-table";
import { When } from "@/components/when";
import { ChangeText, Linked, RecordName } from "../audit-parts";
export const metadata = { title: "Audit entry", robots: { index: false } };

type Entry = { _id: unknown; actorId?: unknown; action: string; target?: string; details?: unknown; at: Date };

/** One audit entry in full: who, when, which record, every field it changed old beside new, and the record's other entries. */
export default async function AuditEntryPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("audit:read");
  const { id } = await params;
  if (!isValidObjectId(id)) notFound();
  const event = await AuditLog.findById(id).lean<Entry>();
  if (!event) notFound();
  // the same record's other entries, newest first, so its story can be read from here
  const others = event.target
    ? await AuditLog.find({ target: event.target, _id: { $ne: event._id } })
        .sort({ at: -1 })
        .limit(10)
        .select("actorId action at")
        .lean<Entry[]>()
    : [];
  const records = await auditRecords([
    String(event.actorId),
    event.target ?? "",
    ...auditDetailRefs(event.details),
    ...others.map((other) => String(other.actorId)),
  ]);
  const named = (key: string) => records.get(key);
  const { rows, unchanged } = auditRows(event.details, named, event.action);
  const changed = rows.filter((row) => row.value === undefined);
  const facts = rows.filter((row) => row.value !== undefined);
  const record = named(event.target ?? "");
  const label = auditLabel(event.action);
  const who = (entry: Entry) => {
    const person = named(String(entry.actorId));
    return person ? <RecordName record={person} /> : <strong>{entry.actorId ? "A removed account" : "System"}</strong>;
  };
  return (
    <section className="page-container">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/super-admin/audit">Audit trail</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">{label}</span>
      </nav>
      <PageHeading
        eyebrow="Owner"
        title={label}
        lead={`${named(String(event.actorId))?.name ?? (event.actorId ? "A removed account" : "System")}, ${formatIst(event.at)}. Entries cannot be edited or deleted.`}
      />
      <section className="panel" aria-labelledby="entry-heading">
        <h2 id="entry-heading">The entry</h2>
        <dl className="order-facts audit-entry">
          <div>
            <dt>When</dt>
            <dd>
              {formatIst(event.at)}
              <small>
                <When at={event.at} />
              </small>
            </dd>
          </div>
          <div>
            <dt>Who</dt>
            <dd>{who(event)}</dd>
          </div>
          <div>
            <dt>Record</dt>
            <dd>
              <RecordName record={record} fallback={event.target} />
            </dd>
          </div>
          {facts.map((row, index) => (
            <div key={index}>
              <dt>{row.label}</dt>
              <dd>
                <ChangeText row={row} />
              </dd>
            </div>
          ))}
          <div>
            <dt>Action code</dt>
            <dd>
              <code>{event.action}</code>
            </dd>
          </div>
        </dl>
      </section>
      {changed.length > 0 ? (
        <section className="panel" aria-labelledby="changes-heading">
          <h2 id="changes-heading">What changed</h2>
          <DataTable
            bare
            exportName={false}
            caption="Each field this entry changed, before and after"
            rows={changed}
            rowKey={(row) => String(changed.indexOf(row))}
            columns={[
              { header: "Field", cell: (row) => <strong>{row.label}</strong> },
              {
                header: "Before",
                cell: (row) => (
                  <span className="audit-before">
                    <Linked text={row.before} href={row.links?.before} />
                  </span>
                ),
              },
              {
                header: "After",
                cell: (row) => (
                  <span className="audit-after">
                    <Linked text={row.after} href={row.links?.after} />
                  </span>
                ),
              },
            ]}
          />
          {unchanged > 0 && (
            <p className="muted">
              {unchanged} other {unchanged === 1 ? "field" : "fields"} stayed the same.
            </p>
          )}
        </section>
      ) : (
        !facts.length && <p className="muted">{unchanged ? "It was saved with nothing changed." : "Nothing more was recorded for this entry."}</p>
      )}
      {others.length > 0 && (
        <section className="panel" aria-labelledby="others-heading">
          <h2 id="others-heading">Other entries about {record?.name ?? "this record"}</h2>
          <DataTable
            bare
            rowsOnPhone
            exportName={false}
            caption="The latest other entries about the same record, newest first"
            rows={others}
            rowKey={(other) => String(other._id)}
            columns={[
              {
                header: "What happened",
                cell: (other) => (
                  <span className="audit-what">
                    <Link href={`/super-admin/audit/${other._id}`}>{auditLabel(other.action)}</Link>
                  </span>
                ),
              },
              { header: "When", cell: (other) => <When at={other.at} /> },
              { header: "Who", cell: (other) => who(other) },
            ]}
          />
        </section>
      )}
    </section>
  );
}
