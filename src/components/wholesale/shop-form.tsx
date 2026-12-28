import { ActionForm } from "@/components/action-form";
import { saveShopAction } from "@/lib/wholesale/actions";
import type { Shop } from "@/lib/wholesale/shops";
import { SHOP_KINDS } from "@/lib/wholesale/words";

export function ShopForm({ shop, owner }: { shop?: Shop; owner: boolean }) {
  return (
    <ActionForm action={saveShopAction} submit={shop ? "Save details" : "Add shop"} className="form-stack panel">
      {shop && <input type="hidden" name="shopId" value={shop.id} />}
      <label>
        Shop’s name
        <input name="name" defaultValue={shop?.name} required maxLength={80} autoComplete="off" />
      </label>
      <label>
        <span>
          Mobile number <small>bills go to the first one; put a comma between two</small>
        </span>
        <input name="phones" defaultValue={shop?.phones.join(", ")} inputMode="tel" autoComplete="off" />
      </label>
      <div className="wa-row">
        <label>
          Owner’s name
          <input name="ownerName" defaultValue={shop?.ownerName} maxLength={80} autoComplete="off" />
        </label>
        <label>
          Town
          <input name="town" defaultValue={shop?.town} maxLength={60} autoComplete="off" />
        </label>
      </div>
      <details className="wa-more" open={Boolean(shop)}>
        <summary>Address, GSTIN and more</summary>
        <label>
          Address
          <input name="address" defaultValue={shop?.address} maxLength={300} autoComplete="off" />
        </label>
        <div className="wa-row">
          <label>
            PIN code
            <input name="pin" defaultValue={shop?.pin} inputMode="numeric" pattern="\d{6}" title="Six digits" />
          </label>
          <label>
            GSTIN
            <input name="gstin" defaultValue={shop?.gstin} maxLength={15} autoCapitalize="characters" autoComplete="off" />
          </label>
        </div>
        <label>
          What it sells
          <select name="kind" defaultValue={shop?.kind ?? ""}>
            <option value="">Not said</option>
            {SHOP_KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>
            Your notes <small>the shop never sees them</small>
          </span>
          <textarea name="notes" defaultValue={shop?.notes} maxLength={1000} rows={2} />
        </label>
      </details>
      {!shop && owner && (
        <label className="checkbox-label">
          <input type="checkbox" name="test" />
          <span>
            This is a test shop <small>everything made for it is a test, always</small>
          </span>
        </label>
      )}
    </ActionForm>
  );
}
