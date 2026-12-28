"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenText, ClipboardList, Grid2X2, House, PackageCheck } from "lucide-react";
import { AccountMenu, type MenuLink } from "@/components/account-menu";
import { useDraft } from "./draft";

export type ChromeProps = {
  user: { name: string; phone?: string; email?: string } | null;
  /** The shop's name, once it can buy: only then are there orders and a khata. */
  shopName: string | null;
  /** Staff look at the items and normal rates. */
  staff: boolean;
  links: MenuLink[];
};

function useTabs({ shopName, staff }: ChromeProps) {
  const pathname = usePathname();
  const under = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const items = { href: "/items", label: "Items", Icon: Grid2X2, active: under("/items"), order: false };
  if (!shopName) return staff ? [{ href: "/", label: "Home", Icon: House, active: pathname === "/", order: false }, items] : [];
  return [
    { href: "/", label: "Home", Icon: House, active: pathname === "/", order: false },
    items,
    { href: "/order", label: "My list", Icon: ClipboardList, active: under("/order"), order: true },
    { href: "/orders", label: "Orders", Icon: PackageCheck, active: under("/orders"), order: false },
    { href: "/khata", label: "Khata", Icon: BookOpenText, active: under("/khata") || under("/bills"), order: false },
  ];
}

export function WholesaleHeader(props: ChromeProps) {
  const { count } = useDraft();
  const tabs = useTabs(props);
  return (
    <header className="ws-header">
      <div className="ws-bar">
        <Link href="/" className="ws-brand">
          Agarwal <span>Wholesale</span>
        </Link>
        {tabs.length > 0 && (
          <nav className="ws-nav" aria-label="Wholesale">
            {tabs.slice(1).map(({ href, label, active, order }) => (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}>
                {label}
                {order && count > 0 && <b>{count}</b>}
              </Link>
            ))}
          </nav>
        )}
        {props.shopName && <span className="ws-shop-name">{props.shopName}</span>}
        {props.user ? (
          <AccountMenu label="My account" name={props.user.name} phone={props.user.phone} email={props.user.email} links={props.links} workspace={[]} workspaceLabel="" signOutLabel="Sign out" />
        ) : (
          <Link href="/login" className="ws-signin">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}

export function WholesaleTabs(props: ChromeProps) {
  const { count } = useDraft();
  const tabs = useTabs(props);
  if (!tabs.length) return null;
  return (
    <nav className="mobile-nav" aria-label="Wholesale menu">
      {tabs.map(({ href, label, Icon, active, order }) => (
        <Link key={href} href={href} aria-current={active ? "page" : undefined}>
          <span className="nav-icon">
            <Icon size={21} aria-hidden="true" />
            {order && count > 0 && (
              <b className="nav-count" aria-hidden="true">
                {count}
              </b>
            )}
          </span>
          <span className="nav-label">{label}</span>
          {order && count > 0 && (
            <span className="sr-only">
              , {count} {count === 1 ? "item" : "items"}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
