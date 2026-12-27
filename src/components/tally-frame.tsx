import Link from "next/link";
import type { Metadata } from "next";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/lib/auth/actions";
import type { Identity } from "@/lib/auth/session";
import { tallyUrl } from "@/lib/tally/host";
import { TallyNav } from "./tally-nav";

export const tallyMetadata = (): Metadata => ({
  metadataBase: new URL(tallyUrl()),
  title: { default: "Tally | Agarwal Online", template: "%s | Tally, Agarwal Online" },
  description: "Agarwal Online’s bills for TallyPrime.",
  robots: { index: false, follow: false },
});

/** The Tally address's own header, around every page there. The root layout uses it instead of the shop's. */
export function TallyFrame({ user, children }: { user: Identity | null; children: React.ReactNode }) {
  return (
    <>
      <header className="tally-header">
        <div className="tally-bar">
          <Link href="/" className="tally-brand">
            Agarwal <span>Tally</span>
          </Link>
          {user && (
            <form action={logoutAction} className="tally-who">
              <span>{user.name}</span>
              <button>
                <LogOut size={16} aria-hidden="true" /> Sign out
              </button>
            </form>
          )}
        </div>
        {user?.tally && <TallyNav />}
      </header>
      <main id="main" className="tally-main">
        {children}
      </main>
    </>
  );
}
