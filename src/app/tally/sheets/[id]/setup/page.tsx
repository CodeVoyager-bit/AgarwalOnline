import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { TallySetup } from "@/components/tally-setup";
import { removeSheetAction } from "@/lib/tally/actions";
import { ledgerNames, tallySheets } from "@/lib/tally/book";
import { requireTallyPage } from "@/lib/tally/host";
export const metadata = { title: "Setup" };

export default async function TallySetupPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTallyPage();
  const { id } = await params;
  const [sheets, ledgers] = await Promise.all([tallySheets(), ledgerNames()]);
  const sheet = sheets.find((each) => each.id === id);
  if (!sheet) notFound();
  return (
    <section className="page-container tally-narrow">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href={`/sheets/${id}`}>{sheet.name}</Link>
        <span aria-hidden="true">/</span>
        <span>Setup</span>
      </nav>
      <PageHeading title={`${sheet.name}: setup`} lead="Type ledger and voucher type names exactly as they are in Tally. Rows already typed use the new setup at once." />
      <TallySetup sheet={sheet} ledgers={ledgers} />
      <section className="tally-part" aria-labelledby="remove-title">
        <h2 id="remove-title">Remove this sheet</h2>
        <p className="muted">Files already made keep their entries.</p>
        <ActionForm action={removeSheetAction} submit="Remove the sheet" buttonClassName="secondary-button" danger confirmMessage={`“${sheet.name}” leaves the menu, and its setup is lost.`}>
          <input type="hidden" name="id" value={id} />
        </ActionForm>
      </section>
    </section>
  );
}
