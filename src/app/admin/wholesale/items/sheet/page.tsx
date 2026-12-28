import { PageHeading } from "@/components/page-heading";
import { Crumbs } from "@/components/wholesale/parts";
import { SheetImport } from "@/components/wholesale/sheet";
import { requireWholesale } from "@/lib/wholesale/page";

export const metadata = { title: "Wholesale items from Excel", robots: { index: false } };

export default async function ItemsSheetPage() {
  await requireWholesale("settings:write");
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Items & rates", "/admin/wholesale/items"]]} here="Excel" />
      <PageHeading eyebrow="Owner" title="Items from Excel" lead="Change many rates at once, or bring in your own list. You see what each row does before anything is saved." />
      <SheetImport kind="items">
        One row is one item. Write <strong>rates</strong> as quantity@rate: 1@85, or 12@85, 48@82 when more costs less. Leave <strong>id</strong> as it is, and empty for a new item. Save the file as CSV.
      </SheetImport>
    </section>
  );
}
