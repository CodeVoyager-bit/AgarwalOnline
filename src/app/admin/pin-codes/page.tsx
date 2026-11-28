import Link from "next/link";
import { MapPin } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { ServiceArea } from "@/lib/db/models";
import { Address } from "@/lib/commerce/models";
import { pinCodeAction } from "@/lib/admin/actions";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { FilterBar } from "@/components/filter-bar";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
export const metadata = { title: "Delivery PIN codes", robots: { index: false } };

/**
 * The PIN codes customers pick from on the address form (PinSelect). The owner and admins add and
 * remove them here; the owner's Settings → Service areas still holds each area's fee and cash rules.
 */
export default async function PinCodesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePage("area:pins");
  const owner = hasPermission(user.roles, "settings:write");
  const q = (await searchParams).q?.trim().slice(0, 40) ?? "";
  const areas = await ServiceArea.find().sort({ name: 1 });
  const live = areas.filter((area) => area.enabled);
  const all = areas.flatMap((area) =>
    area.pincodes.map((pin: string) => ({ pin, area: area.name, on: area.enabled })),
  );
  const counts = new Map(
    (
      await Address.aggregate<{ _id: string; n: number }>([
        { $match: { pin: { $in: all.map((row) => row.pin) } } },
        { $group: { _id: "$pin", n: { $sum: 1 } } },
      ])
    ).map((row) => [row._id, row.n]),
  );
  const rows = all
    .map((row) => ({ ...row, saved: counts.get(row.pin) ?? 0 }))
    .sort((a, b) => a.pin.localeCompare(b.pin));
  const needle = q.toLowerCase();
  const shown = rows.filter((row) => !needle || row.pin.includes(needle) || row.area.toLowerCase().includes(needle));
  return (
    <section className="page-container">
      <PageHeading
        eyebrow="Run the store"
        title="Delivery PIN codes"
        lead="Customers pick from these when they add an address. Add a PIN code once the store can deliver there."
      />
      <div className="panel pin-add">
        <h2>Add a PIN code</h2>
        {live.length ? (
          <ActionForm action={pinCodeAction} submit="Add PIN code" className="form-stack pin-add-form">
            <input type="hidden" name="operation" value="add" />
            <label>
              PIN code
              <input
                name="pin"
                inputMode="numeric"
                pattern="[0-9]{6}"
                minLength={6}
                maxLength={6}
                placeholder="402106"
                autoComplete="off"
                required
              />
            </label>
            {live.length > 1 ? (
              <label>
                Area
                <select name="areaId" required defaultValue="">
                  <option value="" disabled>
                    Choose an area
                  </option>
                  {live.map((area) => (
                    <option key={String(area._id)} value={String(area._id)}>
                      {area.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="muted pin-add-area">Adds to {live[0].name}.</p>
            )}
          </ActionForm>
        ) : (
          <p className="muted">
            No delivery area is switched on, so there’s nowhere to add a PIN code yet.{" "}
            {owner ? (
              <Link href="/super-admin#areas">Switch one on in Settings → Service areas.</Link>
            ) : (
              "The owner switches areas on in Settings."
            )}
          </p>
        )}
      </div>
      <FilterBar label="Find a PIN code" submitLabel="Show PIN codes" clearHref={q ? "/admin/pin-codes" : undefined}>
        <label>
          Search <small>PIN code or area</small>
          <input name="q" defaultValue={q} maxLength={40} inputMode="search" />
        </label>
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          <strong>{shown.length}</strong> {shown.length === 1 ? "PIN code" : "PIN codes"}
          {q ? ` of ${rows.length}` : ""}
        </span>
      </p>
      <DataTable
        caption="Delivery PIN codes with their area, the saved addresses that use them, and a remove button"
        exportName={false}
        rows={shown}
        rowKey={(row) => row.pin}
        columns={[
          { header: "PIN code", cell: (row) => <strong>{row.pin}</strong> },
          {
            header: "Area",
            cell: (row) => (
              <>
                {row.area}
                {!row.on && <small className="muted"> · switched off</small>}
              </>
            ),
          },
          {
            header: "Saved addresses",
            cell: (row) => (row.saved ? `${row.saved} ${row.saved === 1 ? "address" : "addresses"}` : "None yet"),
          },
          {
            header: "Action",
            cell: (row) => (
              <ActionForm
                action={pinCodeAction}
                submit={`Remove ${row.pin}`}
                className="form-stack inline-grant"
                buttonClassName="secondary-button compact-button"
                danger
                confirmMessage={
                  row.saved
                    ? `Customers can’t pick it any more, and the ${row.saved} saved ${row.saved === 1 ? "address that uses it" : "addresses that use it"} won’t be offered at checkout until you add it back.`
                    : "Customers can’t pick it for an address any more. You can add it back at any time."
                }
              >
                <input type="hidden" name="operation" value="remove" />
                <input type="hidden" name="pin" value={row.pin} />
              </ActionForm>
            ),
          },
        ]}
        empty={
          <EmptyState
            icon={MapPin}
            title={q ? "No PIN code matches" : "No PIN codes yet"}
            body={
              q
                ? "Try another number or area, or clear the search."
                : "Add the first PIN code above. Customers can’t save an address until there is one."
            }
            heading="h3"
          />
        }
      />
    </section>
  );
}
