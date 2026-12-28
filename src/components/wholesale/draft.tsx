"use client";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { Unit } from "@/lib/wholesale/words";
import { newId } from "@/lib/new-id";

/**
 * The order a shop is putting together. It stays on the phone it is typed on until it is sent, so it survives a
 * closed window and a lost connection.
 * ponytail: kept in the browser, one per phone; move it to the server if shops start on one phone and finish on another.
 */
export type Written = { name: string; quantity: number; unit: Unit };
export type Draft = {
  /** Item id → how many. */
  lines: Record<string, number>;
  /** Items written in words. */
  written: Written[];
  photo?: { id: string; url: string };
  note?: string;
  ifMissing?: "send" | "call";
  /** Goes with the order, so sending it twice makes one. */
  requestId?: string;
};
const EMPTY: Draft = { lines: {}, written: [] };
const CHANGED = "ws-draft";

type Value = { draft: Draft; count: number; change: (next: (draft: Draft) => Draft) => void; clear: () => void };
const Context = createContext<Value>({ draft: EMPTY, count: 0, change: () => {}, clear: () => {} });
export const useDraft = () => useContext(Context);

function parse(text: string | null): Draft {
  try {
    const value = JSON.parse(text ?? "null") as Draft | null;
    return value && typeof value.lines === "object" && Array.isArray(value.written) ? value : EMPTY;
  } catch {
    return EMPTY;
  }
}
const subscribe = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  window.addEventListener("storage", tell);
  return () => {
    window.removeEventListener(CHANGED, tell);
    window.removeEventListener("storage", tell);
  };
};

export function DraftProvider({ shopId, children }: { shopId: string | null; children: React.ReactNode }) {
  const key = `ws-order:${shopId}`;
  const text = useSyncExternalStore(
    subscribe,
    () => (shopId ? localStorage.getItem(key) : null),
    () => null,
  );
  const draft = useMemo(() => parse(text), [text]);
  const change = useCallback(
    (next: (draft: Draft) => Draft) => {
      if (!shopId) return;
      const made = next(parse(localStorage.getItem(key)));
      localStorage.setItem(key, JSON.stringify({ ...made, requestId: made.requestId ?? newId() }));
      window.dispatchEvent(new Event(CHANGED));
    },
    [key, shopId],
  );
  const clear = useCallback(() => {
    localStorage.removeItem(key);
    window.dispatchEvent(new Event(CHANGED));
  }, [key]);
  const count = Object.keys(draft.lines).length + draft.written.length + (draft.photo ? 1 : 0);
  const value = useMemo(() => ({ draft, count, change, clear }), [draft, count, change, clear]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
