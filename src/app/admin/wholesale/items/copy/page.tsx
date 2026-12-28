import { PageHeading } from "@/components/page-heading";
import { CopyPicker } from "@/components/wholesale/copy-picker";
import { Crumbs } from "@/components/wholesale/parts";
import { copySources } from "@/lib/wholesale/copy";
import { requireWholesale } from "@/lib/wholesale/page";

export const metadata = { title: "Copy items to wholesale", robots: { index: false } };

export default async function CopyItemsPage() {
  const { mode } = await requireWholesale("settings:write");
  return (
    <section className="page-container wa-narrow">
      <Crumbs trail={[["Items & rates", "/admin/wholesale/items"]]} here="Copy from Agarwal Online" />
      <PageHeading
        eyebrow="Owner"
        title="Copy from Agarwal Online"
        lead={`Makes separate wholesale items with the name, photo, MRP, GST and HSN. Cost and stock aren’t copied, and nothing changes in Agarwal Online.${mode === "testing" ? " Copies made now are test items: clear them later, or keep the ones you want." : ""}`}
      />
      <CopyPicker sources={await copySources()} />
    </section>
  );
}
