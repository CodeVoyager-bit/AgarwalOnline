"use client";

import { useActionState } from "react";
import { usePathname } from "next/navigation";
import { Heart } from "lucide-react";
import { wishlistAction } from "@/lib/engagement/actions";
import { safeAction } from "./safe-action";

const toggleSaved = safeAction(wishlistAction);

export function WishlistButton({
  productId,
  name,
  saved = false,
  mr = false,
}: {
  productId: string;
  /** Product name, so a list of Save buttons reads as distinct controls to a screen reader. */
  name: string;
  saved?: boolean;
  mr?: boolean;
}) {
  const [state, action, pending] = useActionState(toggleSaved, { saved });
  // where a signed-out tap returns after signing in
  const here = usePathname();
  return (
    <form action={action} className="wishlist-control">
      <input type="hidden" name="productId" value={productId} />
      {/* what this tap asks for, so a stale heart can't remove what it means to save */}
      <input type="hidden" name="want" value={state.saved ? "0" : "1"} />
      <input type="hidden" name="then" value={here} />
      <button
        aria-label={
          mr
            ? state.saved
              ? `${name} आवडत्या यादीतून काढा`
              : `${name} आवडत्या यादीत जतन करा`
            : state.saved
              ? `Remove ${name} from wishlist`
              : `Save ${name} to wishlist`
        }
        aria-pressed={state.saved}
        className={state.saved ? "saved" : ""}
        disabled={pending}
      >
        <Heart size={17} fill={state.saved ? "currentColor" : "none"} />
        <span>
          {pending ? (mr ? "जतन होत आहे…" : "Saving…") : state.saved ? (mr ? "जतन केले" : "Saved") : mr ? "जतन करा" : "Save"}
        </span>
      </button>
      {state.error && <small role="alert">{state.error}</small>}
    </form>
  );
}
