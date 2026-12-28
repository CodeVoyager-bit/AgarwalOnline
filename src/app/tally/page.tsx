import Link from "next/link";
import { BookOpenText, Download } from "lucide-react";
import { formatIst, formatPrice } from "@/lib/display";
import { addTallyNamesAction, makeTallyFileAction, undoTallyFileAction } from "@/lib/tally/actions";
import { requireTallyPage } from "@/lib/tally/host";
import { tallyHome } from "@/lib/tally/service";
import { showDay } from "@/lib/tally/sheets";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
export const metadata = { title: "Make a file" };

const number = (n: number) => n.toLocaleString("en-IN");

export default async function TallyHomePage() {
  await requireTallyPage();
  const { settings, parts, unknown, files } = await tallyHome();
  const ready = parts.reduce((sum, part) => sum + part.ready, 0);
  const names = [...unknown.ledgers, ...unknown.items];
  return (
    <section className="page-container">
      <PageHeading title="Make a file" lead="Everything that is ready goes into one file to import into TallyPrime, instead of being typed there." />
      {!settings && (
        <p className="notice">
          To send the website’s bills too, <Link href="/ledgers">fill in the ledger names</Link> and the day to start from.
        </p>
      )}
      <ActionForm action={makeTallyFileAction} submit="Make the file" disabled={!ready} className="form-stack tally-make">
        <table className="tally-parts">
          <caption className="sr-only">What can go in the file</caption>
          <thead>
            <tr>
              <th scope="col">In the file</th>
              <th scope="col">Ready</th>
              <th scope="col">Total</th>
              <th scope="col">To finish</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((part) => (
              <tr key={part.id}>
                <th scope="row">
                  {/* a part with nothing ready has nothing to choose */}
                  <input type="checkbox" name="parts" value={part.id} aria-label={`Put ${part.name} in the file`} defaultChecked={part.ready > 0} disabled={!part.ready} />
                  <Link href={part.href}>{part.name}</Link>
                </th>
                <td className="tnum">{part.ready ? number(part.ready) : <span className="muted">None</span>}</td>
                <td className="tnum">{part.ready ? formatPrice(part.totalPaise) : ""}</td>
                <td className="tnum">{part.unfinished ? <Link href={part.href}>{number(part.unfinished)}</Link> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ActionForm>
      {names.length > 0 && (
        <div className="notice tally-unknown">
          <p>
            <strong>Tally may refuse these names.</strong> They aren’t in <Link href="/lists">the names brought over from Tally</Link>. Correct them, or if you have since made them in Tally, add them to the list.
          </p>
          <p>{names.join(" · ")}</p>
          <ActionForm action={addTallyNamesAction} submit={names.length === 1 ? "It is in Tally" : "They are all in Tally"} buttonClassName="secondary-button compact-button">
            {unknown.ledgers.map((name) => (
              <input key={name} type="hidden" name="ledgers" value={name} />
            ))}
            {unknown.items.map((name) => (
              <input key={name} type="hidden" name="items" value={name} />
            ))}
          </ActionForm>
        </div>
      )}
      <section className="tally-part" aria-labelledby="files-title">
        <h2 id="files-title">Files made</h2>
        <DataTable
          caption="Files made for Tally, newest first"
          exportName="Tally files"
          rows={files}
          rowKey={(file) => file.fileAt.toISOString()}
          columns={[
            { header: "Made", cell: (file) => formatIst(file.fileAt) },
            { header: "Dates in it", cell: (file) => (file.first === file.last ? showDay(file.first) : `${showDay(file.first)} to ${showDay(file.last)}`) },
            { header: "Entries", numeric: true, text: (file) => file.count, cell: (file) => number(file.count) },
            { header: "Total", numeric: true, text: (file) => file.totalPaise / 100, cell: (file) => formatPrice(file.totalPaise) },
            {
              header: "Action",
              cell: (file) => (
                <div className="tally-file-actions">
                  {/* no `download` attribute: if the file can't be made, its page says why */}
                  <a className="secondary-button compact-button" href={`/api/staff/export/tally?file=${file.fileAt.toISOString()}`}>
                    <Download size={16} aria-hidden="true" /> Download
                  </a>
                  <ActionForm
                    action={undoTallyFileAction}
                    submit="Take back"
                    buttonClassName="text-button"
                    className="tally-undo"
                    confirmMessage="Its entries become ready again, to correct and put in a new file. Only do this if Tally refused the file, or after deleting its entries in Tally; otherwise they would be there twice."
                  >
                    <input type="hidden" name="fileAt" value={file.fileAt.toISOString()} />
                  </ActionForm>
                </div>
              ),
            },
          ]}
          empty={
            <EmptyState
              icon={BookOpenText}
              title="No files yet"
              body="Once something is ready, make a file here and download it. Each entry goes in one file only."
              heading="h3"
            />
          }
        />
        <details className="panel create-staff">
          <summary>How to import a file into Tally</summary>
          <ol>
            <li>Back up your company in Tally first.</li>
            <li>Open the company, press Alt+O (Import) and choose Transactions.</li>
            <li>Choose XML as the format, pick the downloaded file and import it.</li>
            <li>Open the Day Book and check the number of entries and the total against the list above.</li>
          </ol>
          <p className="muted">
            Import each file once. Importing it again can enter everything twice, depending on your Tally settings. If Tally refuses a file, correct what it names, choose Take back, and make a new one.
          </p>
        </details>
      </section>
    </section>
  );
}
