import { Tags } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { PageHeading } from "@/components/page-heading";
import { tallyNamesAction } from "@/lib/tally/actions";
import { requireTallyPage } from "@/lib/tally/host";
import { NAMES_AT_ONCE, tallyNames, type NamesShown } from "@/lib/tally/service";
export const metadata = { title: "Item names" };

const SHOWN: Record<NamesShown, string> = {
  missing: "No name yet",
  waiting: "Bills are waiting for them",
  unrated: "No GST rate",
  all: "All items",
};

export default async function TallyNamesPage({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  await requireTallyPage();
  const params = await searchParams;
  const show = params.show && Object.hasOwn(SHOWN, params.show) ? (params.show as NamesShown) : "missing";
  const q = params.q?.trim().slice(0, 80) ?? "";
  const { rows, total } = await tallyNames({ q, show });
  return (
    <section className="page-container tally-narrow">
      <PageHeading title="Item names" lead="Type each item’s name exactly as it is in Tally. Bills with an item that has no name wait for it." />
      <FilterBar label="Find items" clearHref={q || show !== "missing" ? "/names" : undefined}>
        <label>
          Search
          <input type="search" name="q" defaultValue={q} placeholder="Item or SKU" maxLength={80} />
        </label>
        <label className="filter-keep">
          Show
          <select name="show" defaultValue={show}>
            {Object.entries(SHOWN).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>
      <p className="results-line" role="status">
        <span>
          <strong>{total.toLocaleString("en-IN")}</strong> {total === 1 ? "item" : "items"}
          {total > rows.length && ` · the first ${NAMES_AT_ONCE} are here; ${show === "all" ? "search to find the rest" : "save these to see more"}`}
        </span>
      </p>
      {show === "unrated" && total > 0 && (
        <p className="notice">Only the owner can set a GST rate, in Agarwal Online’s stock sheet. Tell them the rate and HSN code for these.</p>
      )}
      {rows.length ? (
        // the lines shown are part of the key: a new search draws its own boxes, never another item's typing
        <ActionForm key={`${q}|${show}`} action={tallyNamesAction} submit="Save names" className="form-stack tally-names">
          {rows.map((row) => (
            <label key={row.id}>
              {/* only a name that differs from this is saved, so two people filling in names don't undo each other */}
              <input type="hidden" name={`was-${row.id}`} value={row.tallyName} />
              <span>
                {row.name}, {row.label}
                <small>
                  {row.sku} · {row.rate == null ? "No GST rate" : `GST ${row.rate}%`}
                  {row.hsn && ` · HSN ${row.hsn}`}
                </small>
              </span>
              <input name={row.id} defaultValue={row.tallyName} maxLength={120} autoComplete="off" spellCheck={false} placeholder="Name in Tally" />
            </label>
          ))}
        </ActionForm>
      ) : (
        <EmptyState
          icon={Tags}
          title={q ? "Nothing matches" : "Nothing to fill in"}
          body={q ? "Check the spelling, or show all items." : "Every item here has what Tally needs."}
          heading="h2"
        />
      )}
    </section>
  );
}
