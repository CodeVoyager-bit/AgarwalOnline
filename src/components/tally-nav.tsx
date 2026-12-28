"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** The menu: beside the page on a laptop, one row to swipe along on a phone. */
export function TallyNav({ sheets }: { sheets: { id: string; name: string }[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const groups = [
    { links: [{ href: "/", label: "Make a file" }] },
    { title: "Enter", links: [...sheets.map(({ id, name }) => ({ href: `/sheets/${id}`, label: name })), { href: "/sheets/new", label: "Add a sheet" }] },
    { title: "Website", links: [{ href: "/bills", label: "Website bills" }, { href: "/names", label: "Item names" }, { href: "/ledgers", label: "Ledgers" }] },
    { title: "Tally", links: [{ href: "/lists", label: "Names in Tally" }] },
  ];
  const here = (href: string) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
  // on a phone the open page's link may be off the side of the row
  useEffect(() => {
    const link = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (link && nav.current) nav.current.scrollLeft = link.offsetLeft - 24;
  }, [pathname]);
  return (
    <nav className="tally-nav" aria-label="Tally" ref={nav}>
      {groups.map(({ title, links }) => (
        <div key={title ?? "file"}>
          {title && <span className="tally-nav-title">{title}</span>}
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={here(href) ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
