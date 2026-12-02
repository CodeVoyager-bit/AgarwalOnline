"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Heart } from "lucide-react";
import { wishlistAction } from "@/lib/engagement/actions";
import { safeAction } from "./safe-action";

const send = safeAction(wishlistAction);

// Hearts this tab has tapped, by product. A tap shows at once and the save runs behind it, so the
// page is never re-rendered for it; a card drawn before the tap (a shelf the category page switches
// to, a page from the back button) reads the tap from here instead of what it was drawn with.
// ponytail: per tab; a save made in another tab shows here after that page is loaded again.
const tapped = new Map<string, boolean>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
/** Record a product as saved or not here, as a tap would: filing it on a board saves it too. */
export const mark = (productId: string, saved: boolean) => {
  tapped.set(productId, saved);
  for (const listener of listeners) listener();
};
// one save at a time for each product, in tap order: save-then-unsave can't arrive the wrong way round
const queues = new Map<string, Promise<unknown>>();

/** Whether a product is saved: what this tab last tapped, else what the page was drawn with. */
export function useSaved(productId: string, drawn: boolean) {
  return useSyncExternalStore(subscribe, () => tapped.get(productId) ?? drawn, () => drawn);
}

/** The heart's tap: saved or not on screen at once, told to the store behind it, put back if it refuses. */
export function useHeart(productId: string, drawn: boolean) {
  const saved = useSaved(productId, drawn);
  const [error, setError] = useState<string>();
  async function tap(form: FormData) {
    const want = form.get("want") === "1";
    mark(productId, want);
    setError(undefined);
    const run = (queues.get(productId) ?? Promise.resolve()).then(() => send({ saved: !want }, form));
    queues.set(productId, run.catch(() => {}));
    try {
      const result = await run;
      if (result.error) {
        mark(productId, result.saved ?? !want);
        setError(result.error);
      }
    } catch (e) {
      // signed out: off to sign in first, and nothing was saved
      mark(productId, !want);
      throw e;
    }
  }
  return { saved, error, tap };
}

export function WishlistButton({
  productId,
  name,
  saved: drawn = false,
  mr = false,
}: {
  productId: string;
  /** Product name, so a list of Save buttons reads as distinct controls to a screen reader. */
  name: string;
  saved?: boolean;
  mr?: boolean;
}) {
  const { saved, error, tap } = useHeart(productId, drawn);
  // where a signed-out tap returns after signing in
  const here = usePathname();
  return (
    <form action={tap} className="wishlist-control">
      <input type="hidden" name="productId" value={productId} />
      {/* what this tap asks for, so a stale heart can't remove what it means to save */}
      <input type="hidden" name="want" value={saved ? "0" : "1"} />
      <input type="hidden" name="then" value={here} />
      {/* a toggle keeps one name; "pressed" says whether it's saved */}
      <button
        aria-label={mr ? `${name} आवडत्या यादीत जतन करा` : `Save ${name} to wishlist`}
        aria-pressed={saved}
        className={saved ? "saved" : ""}
      >
        <Heart size={17} fill={saved ? "currentColor" : "none"} />
        <span>{saved ? (mr ? "जतन केले" : "Saved") : mr ? "जतन करा" : "Save"}</span>
      </button>
      {error && <small role="alert">{error}</small>}
    </form>
  );
}
