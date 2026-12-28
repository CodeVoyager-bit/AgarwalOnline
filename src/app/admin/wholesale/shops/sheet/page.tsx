import { PageHeading } from "@/components/page-heading";
import { Crumbs } from "@/components/wholesale/parts";
import { SheetImport } from "@/components/wholesale/sheet";
import { requireWholesale } from "@/lib/wholesale/page";

export const metadata = { title: "Wholesale shops from Excel", robots: { index: false } };

export default async function ShopsSheetPage() {
  await requireWholesale("settings:write");
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Shops & khata", "/admin/wholesale/shops"]]} here="Excel" />
      <PageHeading eyebrow="Owner" title="Shops from Excel" lead="Bring in your present buyers with what each one owes today. You see what each row does before anything is saved." />
      <SheetImport kind="shops">
        One row is one shop. <strong>udhaar_limit</strong> and <strong>old_balance</strong> are in rupees, <strong>days</strong> is how long they get to pay. An old balance can be put in once for each shop. Leave{" "}
        <strong>id</strong> as it is, and empty for a new shop. Save the file as CSV.
      </SheetImport>
    </section>
  );
}
