import { PageHeading } from "@/components/page-heading";
import { TallyNames } from "@/components/tally-names";
import { requireTallyPage } from "@/lib/tally/host";
import { tallyLists } from "@/lib/tally/lists";
import { namesAsLines } from "@/lib/tally/names";
export const metadata = { title: "Names in Tally" };

export default async function TallyListsPage() {
  await requireTallyPage();
  const { ledgers, items } = await tallyLists();
  return (
    <section className="page-container tally-narrow">
      <PageHeading title="Names in Tally" lead="Bring over the ledgers and stock items Tally has. Every sheet then offers them as you type, and warns about a name Tally would refuse." />
      <TallyNames ledgers={namesAsLines(ledgers)} items={namesAsLines(items)} />
      <details className="panel create-staff">
        <summary>How to get them out of Tally</summary>
        <ol>
          <li>Open the company in TallyPrime and press Alt+E (Export), then choose Masters.</li>
          <li>For the type of masters choose All Masters, and XML as the file format.</li>
          <li>Export it, and choose that file here.</li>
        </ol>
        <p className="muted">Or paste names below, one on each line. A ledger’s group can follow after a tab, as Excel pastes it; the bank and cash groups are how a transfer between your own accounts is recognised.</p>
      </details>
    </section>
  );
}
