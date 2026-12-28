import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { addSheetAction } from "@/lib/tally/actions";
import { requireTallyPage } from "@/lib/tally/host";
import { TEMPLATES } from "@/lib/tally/sheets";
export const metadata = { title: "Add a sheet" };

export default async function NewTallySheetPage() {
  await requireTallyPage();
  return (
    <section className="page-container tally-narrow">
      <PageHeading title="Add a sheet" lead="One for each kind of work you do in Tally: a second bank, salaries, rent, anything. You choose its ledgers and columns next." />
      <ActionForm action={addSheetAction} submit="Add the sheet">
        <label>
          Name <small>What the menu calls it, like “SBI account” or “Salaries”</small>
          <input name="name" required maxLength={40} autoComplete="off" />
        </label>
        <fieldset className="tally-templates">
          <legend>Start from</legend>
          {Object.entries(TEMPLATES).map(([key, { title, about }], index) => (
            <label key={key}>
              <input type="radio" name="template" value={key} defaultChecked={!index} />
              <span>
                <strong>{title}</strong>
                <small>{about}</small>
              </span>
            </label>
          ))}
        </fieldset>
      </ActionForm>
    </section>
  );
}
