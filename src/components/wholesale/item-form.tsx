import { ActionForm } from "@/components/action-form";
import { MoneyInput } from "@/components/money-input";
import { PhotoInput } from "@/components/photo-input";
import { GST_RATES } from "@/lib/tax/gst";
import { saveItemAction } from "@/lib/wholesale/actions";
import type { Item } from "@/lib/wholesale/items";
import { UNITS } from "@/lib/wholesale/words";
import { ItemPhoto } from "./parts";

const rupees = (paise?: number) => (paise == null ? undefined : paise / 100);

/** Adding an item and changing one are the same form. Staff may set a first rate; after that only an owner changes it. */
export function ItemForm({ item, owner, categories }: { item?: Item; owner: boolean; categories: string[] }) {
  const rateLocked = Boolean(item?.slabs.length) && !owner;
  return (
    <ActionForm action={saveItemAction} submit={item ? "Save item" : "Add item"} className="form-stack panel">
      {item && <input type="hidden" name="itemId" value={item.id} />}
      <input type="hidden" name="photo" value={item?.photo ?? ""} />
      <fieldset className="form-section">
        <legend>What it is</legend>
        <label>
          Name
          <input name="name" defaultValue={item?.name} required maxLength={120} autoComplete="off" />
        </label>
        <div className="wa-row">
          <label>
            One is a
            <select name="unit" defaultValue={item?.unit ?? "piece"}>
              {UNITS.map((unit) => (
                <option key={unit.value} value={unit.value}>
                  {unit.one}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Of <small>if it helps</small>
            </span>
            <input name="unitNote" defaultValue={item?.unitNote} maxLength={40} placeholder="10 pens" autoComplete="off" />
          </label>
        </div>
        <label>
          <span>
            Category <small>groups the list</small>
          </span>
          <input name="category" defaultValue={item?.category} maxLength={60} list="wa-categories" autoComplete="off" />
        </label>
        <datalist id="wa-categories">
          {categories.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <div className="wa-photo-field">
          <ItemPhoto src={item?.photo} size={64} />
          <label>
            {item?.photo ? "Another photo" : "Photo"}
            <PhotoInput name="photoFile" required={false} />
          </label>
        </div>
        {item?.photo && (
          <label className="checkbox-label">
            <input type="checkbox" name="removePhoto" /> Take the photo off
          </label>
        )}
      </fieldset>

      <fieldset className="form-section">
        <legend>Rate</legend>
        {rateLocked ? (
          <>
            <p className="muted">Only an owner can change a rate that is already set. On one bill or order you can give a different rate.</p>
            <ul className="wa-rates">
              {item!.slabs.map((slab) => (
                <li key={slab.minQuantity}>
                  {slab.minQuantity}+ at ₹{slab.pricePaise / 100}
                </li>
              ))}
            </ul>
            {item!.slabs.map((slab, index) => (
              <span key={slab.minQuantity} hidden>
                <input type="hidden" name={`slab${index}Quantity`} value={slab.minQuantity} />
                <input type="hidden" name={`slab${index}Rupees`} value={slab.pricePaise / 100} />
              </span>
            ))}
            <input type="hidden" name="step" value={item!.step} />
          </>
        ) : (
          <>
            <div className="wa-row">
              <label>
                <span>
                  Rate for one <small>with GST</small>
                </span>
                <MoneyInput name="slab0Rupees" defaultValue={rupees(item?.slabs[0]?.pricePaise)} required={false} />
              </label>
              <label>
                <span>
                  From quantity <small>the least</small>
                </span>
                <input name="slab0Quantity" defaultValue={item?.slabs[0]?.minQuantity} inputMode="numeric" pattern="[0-9]*" placeholder="1" />
              </label>
            </div>
            <details className="wa-more" open={(item?.slabs.length ?? 0) > 1}>
              <summary>Lower rates for bigger quantities</summary>
              {[1, 2, 3].map((index) => (
                <div className="wa-row" key={index}>
                  <label>
                    Rate
                    <MoneyInput name={`slab${index}Rupees`} defaultValue={rupees(item?.slabs[index]?.pricePaise)} required={false} />
                  </label>
                  <label>
                    From quantity
                    <input name={`slab${index}Quantity`} defaultValue={item?.slabs[index]?.minQuantity} inputMode="numeric" pattern="[0-9]*" />
                  </label>
                </div>
              ))}
            </details>
            <label>
              <span>
                Shops order it in sets of <small>12 for the dozen, 1 for any quantity</small>
              </span>
              <input name="step" defaultValue={item?.step ?? 1} inputMode="numeric" pattern="[0-9]*" required />
            </label>
          </>
        )}
        <label>
          <span>
            MRP <small>printed on one; no rate can be above it</small>
          </span>
          <MoneyInput name="mrpRupees" defaultValue={rupees(item?.mrpPaise)} required={false} />
        </label>
        {owner && (
          <div className="wa-row">
            <label>
              <span>
                Your cost <small>only owners see it</small>
              </span>
              <MoneyInput name="costRupees" defaultValue={rupees(item?.costPaise)} required={false} />
            </label>
            <label>
              <span>
                Lowest rate staff may give <small>blank uses the limit in Settings</small>
              </span>
              <MoneyInput name="lowestRupees" defaultValue={rupees(item?.lowestPaise)} required={false} />
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className="form-section">
        <legend>For the bill</legend>
        <div className="wa-row">
          <label>
            GST rate
            <select name="gstRatePercent" defaultValue={item?.gstRatePercent ?? ""}>
              <option value="">Not set</option>
              {GST_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}%
                </option>
              ))}
            </select>
          </label>
          <label>
            HSN code
            <input name="hsnCode" defaultValue={item?.hsnCode} inputMode="numeric" pattern="\d{4}(\d{2}){0,2}" title="4, 6 or 8 digits" />
          </label>
        </div>
        <div className="wa-row">
          <label>
            <span>
              Short code <small>type RP1 instead of the name</small>
            </span>
            <input name="shortCode" defaultValue={item?.shortCode} maxLength={20} autoComplete="off" autoCapitalize="characters" />
          </label>
          <label>
            <span>
              Barcode <small>scan it here</small>
            </span>
            <input name="barcode" defaultValue={item?.barcode} maxLength={40} autoComplete="off" />
          </label>
        </div>
        <label>
          <span>
            Name in Tally <small>if it is different</small>
          </span>
          <input name="tallyName" defaultValue={item?.tallyName} maxLength={100} autoComplete="off" />
        </label>
      </fieldset>
    </ActionForm>
  );
}
