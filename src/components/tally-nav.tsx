"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/", label: "Bills" },
  { href: "/names", label: "Item names" },
  { href: "/ledgers", label: "Ledgers" },
];

export function TallyNav() {
  const pathname = usePathname();
  return (
    <nav className="tally-nav" aria-label="Tally">
      {PAGES.map(({ href, label }) => (
        <Link key={href} href={href} aria-current={pathname === href || (href === "/" && pathname.startsWith("/bills/")) ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
