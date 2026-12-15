import { pickedRole, type Role } from "@/lib/auth/permissions";
import Link from "next/link";
import mongoose from "mongoose";
import { ScrollText } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { AuditLog, User } from "@/lib/db/models";
import { AUDIT_GROUPS, auditLabel, type AuditGroup } from "@/lib/audit-labels";
import { PageHeading } from "@/components/page-heading";
import { FilterBar } from "@/components/filter-bar";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { When } from "@/components/when";
import { auditRecords, auditSearch, escapeRegex, type AuditRecord } from "@/lib/audit-records";
import { auditDetailIds, auditRows } from "@/lib/audit-details";
export const metadata = { title: "Audit trail", robots: { index: false } };

const ROLE_NAMES: Record<string, string> = {
  "super-admin": "Owner",
  tech: "Tech",
  admin: "Admin",
  delivery: "Delivery partner",
  customer: "Customer",
};

// names and numbers an entry's details may hold, searched as typed (older entries point at records since deleted)
const DETAIL_TEXT = ["name", "name.en", "number", "order", "billNumber", "area", "pin", "reason", "before.label", "after.label", "before.name", "before.name.en", "after.name", "after.name.en"].map(
  (path) => `details.${path}`,
);
// this many lines of an entry show at once; the rest open under "more"
const SHOWN = 6;

/** What an entry changed, as "field: before → after" lines a shopkeeper can read. */
function Changes({ rows, unchanged }: ReturnType<typeof auditRows>) {
  if (!rows.length) return unchanged ? <small className="muted">Saved with nothing changed</small> : <>—</>;
  const line = (row: (typeof rows)[number], index: number) => (
    <div key={index}>
      <dt>{row.label}</dt>
      <dd>
        {row.value ?? (
          <>
            {row.before !== undefined && (
              <del>
                <span className="sr-only">was </span>
                {row.before}
              </del>
            )}
            {row.before !== undefined && row.after !== undefined && <span aria-hidden="true"> → </span>}
            {row.after !== undefined && (
              <ins>
                <span className="sr-only">{row.before !== undefined ? "now " : ""}</span>
                {row.after}
              </ins>
            )}
          </>
        )}
      </dd>
    </div>
  );
  return (
    <div className="audit-changes">
      <dl>{rows.slice(0, SHOWN).map(line)}</dl>
      {rows.length > SHOWN && (
        <details>
          <summary>{rows.length - SHOWN} more</summary>
          <dl>{rows.slice(SHOWN).map((row, index) => line(row, SHOWN + index))}</dl>
        </details>
      )}
      {unchanged > 0 && rows.some((row) => row.before !== undefined && row.after !== undefined) && (
        <small className="muted">
          {unchanged} other {unchanged === 1 ? "field" : "fields"} unchanged
        </small>
      )}
    </div>
  );
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePage("audit:read");
  const params = await searchParams;
  const group = (params.type && params.type in AUDIT_GROUPS ? params.type : null) as AuditGroup | null;
  const query: Record<string, unknown> = {};
  if (params.actor && mongoose.isValidObjectId(params.actor)) query.actorId = params.actor;
  if (group)
    query.action = {
      $regex: `^(${AUDIT_GROUPS[group].prefixes.map(escapeRegex).join("|")})`,
    };
  if (params.q?.trim()) {
    const text = params.q.trim().slice(0, 80);
    const term = new RegExp(escapeRegex(text), "i");
    // people search in words ("stock") and by what they know ("crayons", an order number, a name); the log
    // stores codes ("inventory.adjust") and record ids
    const [codes, found] = await Promise.all([
      AuditLog.distinct("action").then((all: string[]) => all.filter((code) => term.test(auditLabel(code)))),
      auditSearch(text),
    ]);
    query.$or = [
      { action: term },
      { target: term },
      { action: { $in: codes } },
      { target: { $in: found.targets } },
      { actorId: { $in: found.people } },
      ...DETAIL_TEXT.map((path) => ({ [path]: term })),
    ];
  }
  const from = params.from ? new Date(`${params.from}T00:00:00+05:30`) : null;
  const to = params.to ? new Date(`${params.to}T23:59:59.999+05:30`) : null;
  const validFrom = from && !Number.isNaN(from.getTime()) ? from : null;
  const validTo = to && !Number.isNaN(to.getTime()) ? to : null;
  if (validFrom || validTo)
    query.at = { ...(validFrom ? { $gte: validFrom } : {}), ...(validTo ? { $lte: validTo } : {}) };
  const [events, actors, total] = await Promise.all([
    AuditLog.find(query).sort({ at: -1 }).limit(200).populate("actorId", "name email roles"),
    User.find({ roles: { $in: ["delivery", "admin", "super-admin"] } })
      .sort({ name: 1 })
      .select("name roles"),
    AuditLog.countDocuments(query),
  ]);
  // the records the entries point at and the ids in their details, by name: one lookup for the page
  const records = await auditRecords(events.flatMap((event) => [event.target ?? "", ...auditDetailIds(event.details)]));
  const nameOf = (id: string) => records.get(id)?.name;
  const changes = new Map(events.map((event) => [String(event._id), auditRows(event.details, nameOf, event.action)]));
  const record = (event: (typeof events)[number]): AuditRecord | undefined => (event.target ? records.get(event.target) : undefined);
  const filtered = Boolean(group || params.q || params.actor || validFrom || validTo);
  const keep = (extra: Record<string, string>) =>
    `/super-admin/audit?${new URLSearchParams(
      Object.fromEntries(
        Object.entries({ q: params.q, actor: params.actor, from: params.from, to: params.to, ...extra }).filter(
          ([, value]) => Boolean(value),
        ),
      ) as Record<string, string>,
    )}`;
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Owner"
        title="Audit trail"
        lead="Every sensitive action, who took it and when. Entries cannot be edited or deleted."
        aside={<span className="live-chip">{total} {total === 1 ? "entry" : "entries"}</span>}
      />
      <nav className="catalog-chips" aria-label="Show a kind of activity">
        <Link href={keep({})} aria-current={!group ? "page" : undefined}>
          Everything
        </Link>
        {(Object.keys(AUDIT_GROUPS) as AuditGroup[]).map((key) => (
          <Link key={key} href={keep({ type: key })} aria-current={group === key ? "page" : undefined}>
            {AUDIT_GROUPS[key].label}
          </Link>
        ))}
      </nav>
      <FilterBar label="Filter the audit trail" submitLabel="Filter" clearHref="/super-admin/audit">
        {group && <input type="hidden" name="type" value={group} />}
        <label>
          Search <small>a product, pack, order number, person or action</small>
          <input name="q" defaultValue={params.q} maxLength={80} placeholder="Crayons, 00042, Priya, stock" />
        </label>
        <label>
          Team member
          <select name="actor" defaultValue={params.actor ?? ""}>
            <option value="">Everyone</option>
            {actors.map((actor) => (
              <option key={String(actor._id)} value={String(actor._id)}>
                {actor.name} · {ROLE_NAMES[pickedRole(actor.roles as Role[]) ?? "customer"]}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input name="from" type="date" defaultValue={params.from} />
        </label>
        <label>
          To
          <input name="to" type="date" defaultValue={params.to} />
        </label>
      </FilterBar>
      <DataTable
        caption="Audit entries, newest first: when, who, what happened and to which record"
        exportName="Audit log"
        rows={events}
        rowKey={(event) => String(event._id)}
        columns={[
          { header: "When", cell: (event) => <When at={event.at} /> },
          {
            header: "Who",
            cell: (event) => {
              const actor = event.actorId as unknown as { name?: string; roles?: string[] } | null;
              return (
                <span className="audit-who">
                  <strong>{actor?.name ?? "System"}</strong>
                  {actor?.roles && <small>{ROLE_NAMES[pickedRole(actor.roles as Role[]) ?? "customer"]}</small>}
                </span>
              );
            },
          },
          {
            header: "What happened",
            cell: (event) => (
              <span className="audit-what">
                <strong>{auditLabel(event.action)}</strong>
                <code>{event.action}</code>
              </span>
            ),
          },
          {
            header: "Record",
            cell: (event) => {
              const found = record(event);
              if (!found) return event.target ? <code>{event.target}</code> : "—";
              return (
                <span className="audit-record">
                  {found.href ? <Link href={found.href}>{found.name}</Link> : <strong>{found.name}</strong>}
                  <small>{found.kind}</small>
                </span>
              );
            },
            text: (event) => {
              const found = record(event);
              return found ? `${found.kind}: ${found.name}` : (event.target ?? "");
            },
          },
          {
            header: "What changed",
            cell: (event) => <Changes {...changes.get(String(event._id))!} />,
            text: (event) =>
              changes
                .get(String(event._id))!
                .rows.map((row) => `${row.label}: ${row.value ?? [row.before, row.after].filter((part) => part !== undefined).join(" → ")}`)
                .join("; "),
          },
        ]}
        empty={
          <EmptyState
            icon={ScrollText}
            title={filtered ? "Nothing matches these filters" : "No activity yet"}
            body={
              filtered
                ? "Try a different kind of activity, person or date range."
                : "Sign-ins, stock changes, refunds and staff changes appear here as they happen."
            }
            heading="h3"
          />
        }
      />
      {total > events.length && <p className="muted">Showing the newest {events.length} of {total} entries.</p>}
    </section>
  );
}
