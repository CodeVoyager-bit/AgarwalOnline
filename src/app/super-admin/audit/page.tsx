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
import { auditRecords, auditSearch, roleName } from "@/lib/audit-records";
import { escapeRegex } from "@/lib/escape-regex";
import { auditDetailRefs, auditRows, type AuditRow } from "@/lib/audit-details";
import { ChangeText, RecordName } from "./audit-parts";
export const metadata = { title: "Audit trail", robots: { index: false } };

// names and numbers an entry's details may hold, searched as typed (older entries point at records since deleted)
const DETAIL_TEXT = ["name", "name.en", "number", "order", "billNumber", "area", "pin", "reason", "before.label", "after.label", "before.name", "before.name.en", "after.name", "after.name.en"].map(
  (path) => `details.${path}`,
);
// a row shows this many lines of an entry; the entry's own page shows them all
const SHOWN = 2;
// facts that only repeat the record (its phone, its name) say least in a two-line glimpse
const RESTATES = new Set(["Phone", "Email", "Name", "Order number", "Order", "Area", "PIN code", "Person"]);
const rank = (row: AuditRow) => (row.value === undefined ? 0 : RESTATES.has(row.label) ? 2 : 1);

/** The first lines of what an entry changed, and a link to the rest on the entry's own page. */
function Summary({ rows, unchanged, href }: ReturnType<typeof auditRows> & { href: string }) {
  if (!rows.length) return unchanged ? <small className="muted">Saved with nothing changed</small> : <>—</>;
  return (
    <div className="audit-changes">
      <dl>
        {[...rows].sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN).map((row, index) => (
          <div key={index}>
            <dt>{row.label}</dt>
            <dd>
              <ChangeText row={row} />
            </dd>
          </div>
        ))}
      </dl>
      {rows.length > SHOWN && (
        <Link href={href} className="audit-more">
          See all {rows.length} details
        </Link>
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
    AuditLog.find(query).sort({ at: -1 }).limit(200),
    User.find({ roles: { $in: ["delivery", "counter", "admin", "super-admin"] } })
      .sort({ name: 1 })
      .select("name roles"),
    AuditLog.countDocuments(query),
  ]);
  // who acted, the records the entries point at and what their details name, with their pages: one lookup
  const records = await auditRecords(
    events.flatMap((event) => [String(event.actorId), event.target ?? "", ...auditDetailRefs(event.details)]),
  );
  const named = (key: string) => records.get(key);
  const changes = new Map(events.map((event) => [String(event._id), auditRows(event.details, named, event.action)]));
  const entry = (event: (typeof events)[number]) => `/super-admin/audit/${event._id}`;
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
                {actor.name} · {roleName(actor.roles)}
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
          {
            header: "What happened",
            cell: (event) => (
              <span className="audit-what">
                <Link href={entry(event)}>{auditLabel(event.action)}</Link>
                <code>{event.action}</code>
              </span>
            ),
            text: (event) => `${auditLabel(event.action)} (${event.action})`,
          },
          { header: "When", cell: (event) => <When at={event.at} /> },
          {
            header: "Who",
            cell: (event) => {
              const who = named(String(event.actorId));
              if (who) return <RecordName record={who} />;
              return <strong>{event.actorId ? "A removed account" : "System"}</strong>;
            },
            text: (event) => named(String(event.actorId))?.name ?? (event.actorId ? "A removed account" : "System"),
          },
          {
            header: "Record",
            cell: (event) => <RecordName record={named(event.target ?? "")} fallback={event.target} />,
            text: (event) => {
              const found = named(event.target ?? "");
              return found ? `${found.kind}: ${found.name}` : (event.target ?? "");
            },
          },
          {
            header: "What changed",
            cell: (event) => <Summary {...changes.get(String(event._id))!} href={entry(event)} />,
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
