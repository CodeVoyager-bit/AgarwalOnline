import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/page-heading";
import { istDate } from "@/lib/commerce/delivery";
import { Product } from "@/lib/db/models";
import { tallySettingsAction } from "@/lib/tally/actions";
import { requireTallyPage } from "@/lib/tally/host";
import { tallySettings } from "@/lib/tally/settings";
import { GST_RATES } from "@/lib/tax/gst";
export const metadata = { title: "Ledgers" };

export default async function TallyLedgersPage() {
  await requireTallyPage();
  // 40% only when something is sold at it
  const [saved, topRate] = await Promise.all([tallySettings(), Product.exists({ gstRatePercent: 40 })]);
  const rates = GST_RATES.filter((rate) => rate !== 40 || topRate || saved?.sales40);
  return (
    <section className="page-container tally-narrow">
      <PageHeading
        title="Ledgers"
        lead="Type each ledger’s name exactly as it is in Tally. A bill that needs one you left blank waits until it’s filled in."
      />
      <ActionForm action={tallySettingsAction} submit="Save ledgers">
        <label>
          Start with bills from <small>The first day whose bills have not been typed into Tally yet</small>
          <input type="date" name="startDate" defaultValue={saved?.startDate ?? istDate(new Date())} required />
        </label>
        <div className="staff-form-grid">
          {(
            [
              ["cash", "Cash", "Cash on delivery", saved ? saved.cash : "Cash"],
              ["bank", "Bank", "Paid by UPI or online", saved?.bank],
              ["delivery", "Delivery charges", "What customers pay for delivery", saved?.delivery],
            ] as const
          ).map(([name, label, hint, value]) => (
            <label key={name}>
              {label} <small>{hint}</small>
              <input name={name} defaultValue={value ?? ""} maxLength={100} autoComplete="off" spellCheck={false} />
            </label>
          ))}
        </div>
        {rates.map((rate) => (
          <fieldset className="staff-form-grid tally-rate" key={rate}>
            <legend>Goods at {rate}% GST</legend>
            {(rate ? (["sales", "cgst", "sgst"] as const) : (["sales"] as const)).map((kind) => (
              <label key={kind}>
                {kind === "sales" ? "Sales" : `${kind.toUpperCase()} ${rate / 2}%`}
                <input
                  name={`${kind}${rate}`}
                  defaultValue={(rate || kind === "sales" ? saved?.[`${kind}${rate}`] : "") ?? ""}
                  maxLength={100}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            ))}
          </fieldset>
        ))}
      </ActionForm>
    </section>
  );
}
