import { randomUUID } from "node:crypto";
import { ActionForm } from "@/components/action-form";
import { MoneyInput } from "@/components/money-input";
import { addEntryAction } from "@/lib/wholesale/actions";
import { PAY_WAYS } from "@/lib/wholesale/words";

/** Money a shop pays on its khata, apart from a bill. */
export function PaymentForm({ shopId, owedPaise }: { shopId: string; owedPaise: number }) {
  return (
    <ActionForm action={addEntryAction} submit="Save payment">
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="kind" value="payment" />
      <input type="hidden" name="requestId" value={randomUUID()} />
      <div className="wa-row">
        <label>
          They paid
          <MoneyInput name="amountRupees" defaultValue={owedPaise > 0 ? owedPaise / 100 : undefined} />
        </label>
        <label>
          By
          <select name="method" defaultValue="cash">
            {PAY_WAYS.map((way) => (
              <option key={way.value} value={way.value}>
                {way.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span>
          Note <small>cheque number, who brought it</small>
        </span>
        <input name="note" maxLength={200} autoComplete="off" />
      </label>
    </ActionForm>
  );
}
