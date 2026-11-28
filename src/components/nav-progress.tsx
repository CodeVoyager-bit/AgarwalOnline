"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cleanUrl } from "@/lib/analytics-url";

/*
 * A page that sometimes never arrived (a server waking up, a database connection that died while
 * it slept) left shoppers on the old page or on grey boxes until they thought to refresh, which
 * most don't. Now a page still not here after a few seconds says so with a Try again button, and
 * a few seconds later loads it afresh by itself, as a refresh would.
 */
/** After this long, say so and offer another try. */
const SLOW_MS = 5000;
/** After this long, try again by itself. */
const RETRY_MS = 12000;

/** A full load of `href`, by itself only once per address a minute: a page slow again keeps the button instead of reloading for ever. */
function loadAfresh(href: string, byItself: boolean) {
  if (byItself) {
    // offline or on 2G the page is coming slowly, not stuck: starting over would only make it slower
    const net = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "";
    if (!navigator.onLine || net.endsWith("2g")) return;
    const key = `retried:${new URL(href, location.href).pathname}`;
    try {
      if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return; // no storage, no way to stop a loop: only the button
    }
  }
  location.assign(href);
}

/**
 * Counted in Google Analytics as `slow_page` (where GA is on: components/analytics.tsx made its
 * queue), so which pages keep people waiting, and how often, shows up there instead of in complaints.
 */
function countSlow(where: "skeleton" | "tap", href: string) {
  if (!window.dataLayer) return;
  // gtag reads only `arguments` objects from its queue
  const gtag: (...args: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  gtag("event", "slow_page", { slow_where: where, page_location: cleanUrl(href, location.origin) });
}

function Slow({ href, className = "" }: { href: string; className?: string }) {
  return (
    <div className={`still-loading ${className}`} role="status">
      <p>Taking longer than usual.</p>
      <button type="button" className="secondary-button" onClick={() => loadAfresh(href, false)}>
        Try again
      </button>
    </div>
  );
}

/** On the loading skeleton (app/loading.tsx): the address is already the new page's. */
export function StillLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const notice = window.setTimeout(() => {
      setSlow(true);
      countSlow("skeleton", location.href);
    }, SLOW_MS);
    const retry = window.setTimeout(() => loadAfresh(location.href, true), RETRY_MS);
    return () => {
      clearTimeout(notice);
      clearTimeout(retry);
    };
  }, []);
  return slow ? <Slow href={location.href} /> : null;
}

/**
 * On a slow connection a tapped link shows nothing until the next page arrives, so people tap
 * again or give up. This bar starts the moment a link or a search form is used and finishes when
 * the address changes; the tapped link is marked `data-pending` so it can answer too. A page the
 * app fetches itself (a tapped link it handles, not the browser) that hasn't come gets the same
 * Try again as the skeleton.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const bar = useRef<HTMLDivElement>(null);
  const link = useRef<Element | null>(null);
  const timers = useRef<number[]>([]);
  // the page a tap is waiting for, and the address it was tapped on: shown only while that address is up
  const [stuck, setStuck] = useState<{ href: string; on: string } | null>(null);
  const here = search ? `${pathname}?${search}` : pathname;

  // the new page is here
  useEffect(() => {
    const el = bar.current;
    if (el?.dataset.state === "loading") el.dataset.state = "done";
    link.current?.removeAttribute("data-pending");
    link.current = null;
    timers.current.forEach(clearTimeout);
  }, [pathname, search]);

  useEffect(() => {
    /** `target`: the page the app is fetching itself; the browser shows its own progress for the rest. */
    const start = (from: Element | null, target: string | null) => {
      const el = bar.current;
      if (!el) return;
      link.current?.removeAttribute("data-pending");
      link.current = from;
      from?.setAttribute("data-pending", "");
      el.dataset.state = "";
      void el.offsetWidth; // restart the trickle when a second link is tapped mid-way
      el.dataset.state = "loading";
      timers.current.forEach(clearTimeout);
      setStuck(null);
      const done = () => {
        el.dataset.state = "done";
        link.current?.removeAttribute("data-pending");
      };
      timers.current = target
        ? [
            window.setTimeout(() => {
              setStuck({ href: target, on: location.pathname + location.search });
              countSlow("tap", target);
            }, SLOW_MS), window.setTimeout(() => loadAfresh(target, true), RETRY_MS)]
        : // a download or a cancelled navigation never changes the address
          [window.setTimeout(done, 15000)];
    };
    const leavesPage = (url: URL) =>
      url.origin === location.origin &&
      !/\.\w{2,4}$/.test(url.pathname) && // files, the app download
      (url.pathname !== location.pathname || url.search !== location.search); // not a jump within the page
    // the app's own links stop the browser's navigation and fetch the page themselves; a bill or an export
    // from /api is a file, never retried
    const appFetches = (event: Event, url: URL) => event.defaultPrevented && !url.pathname.startsWith("/api/");

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const a = (event.target as Element).closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href);
      if (leavesPage(url)) start(a, appFetches(event, url) ? url.href : null);
    };
    // search boxes and the PIN check are plain GET forms
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      if (event.defaultPrevented || form.method.toLowerCase() !== "get") return;
      // a GET form always loads a page, even its own address with new filters; the browser shows its progress
      if (new URL(form.action, location.href).origin === location.origin) start(event.submitter, null);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);

  return (
    <>
      <div ref={bar} className="nav-progress" aria-hidden="true" />
      {stuck?.on === here && <Slow href={stuck.href} className="nav-stuck" />}
    </>
  );
}
