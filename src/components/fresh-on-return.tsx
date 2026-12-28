"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Away this long, what is on screen may be old. */
const AWAY_MS = 30_000;

/**
 * The installed app has no refresh button and Android keeps it open for days, so it came back with
 * the menu and page of the day it was opened. Coming back after a while asks for the page again,
 * keeping everything as it is on screen; if the site has a newer version since, Next loads it whole.
 * That would wipe a half-filled form, so a page with something typed or ticked is left alone (its
 * next link does the same job), and so is any page while there is no signal: a failed refresh would
 * swap it for the offline notice.
 */
export function FreshOnReturn() {
  const router = useRouter();
  const pathname = usePathname();
  const typed = useRef(false);
  useEffect(() => {
    typed.current = false;
  }, [pathname]);
  useEffect(() => {
    let left = Infinity;
    const onInput = () => {
      typed.current = true;
    };
    const onVisibility = async () => {
      if (document.visibilityState !== "visible") {
        left = Date.now();
        return;
      }
      const away = Date.now() - left;
      left = Infinity;
      if (away < AWAY_MS || typed.current) return;
      const answers = await fetch("/api/health", { cache: "no-store" }).then((response) => response.ok, () => false);
      if (answers && !typed.current && document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router]);
  return null;
}
