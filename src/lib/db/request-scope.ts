import type { AsyncLocalStorage } from "node:async_hooks";

/**
 * On Cloudflare, what belongs to one request (or one scheduled job): its database client, and how
 * to close it. worker.ts opens the scope around each request and runs the closers once the page has
 * been sent. Elsewhere there is no scope.
 */
export type RequestScope = {
  client?: unknown;
  /** Set once the closers have run: no new client after that. */
  closed?: boolean;
  /** This deployment's version id (the CF_VERSION_METADATA binding). */
  deploy?: string;
  /** The Worker's bindings (BROWSER for bill PDFs). */
  env?: Record<string, unknown>;
  /** Work started in this request that must finish before its client closes. */
  pending: Promise<unknown>[];
  closers: (() => Promise<unknown>)[];
};

/** True inside a Cloudflare Worker, false in Node (`next dev`, Vercel, the tests and scripts). */
export const onCloudflare = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/** The current request's scope; worker.ts keeps the store on globalThis. */
export function requestScope(): RequestScope | undefined {
  return (globalThis as { __requestScope?: AsyncLocalStorage<RequestScope> }).__requestScope?.getStore();
}
