import type { Metadata } from "next";
import { getEnv } from "@/lib/env";
import { taxProfile } from "@/lib/tax/profile";
import { wholesaleUrl } from "@/lib/wholesale/host";
import { wholesaleViewer } from "@/lib/wholesale/viewer";
import { WholesaleHeader, WholesaleTabs } from "./chrome";
import { DraftProvider } from "./draft";

export async function wholesaleMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(wholesaleUrl()),
    title: { default: "Agarwal Wholesale", template: "%s | Agarwal Wholesale" },
    description: "Order stock for your shop from Agarwal Stores at your own wholesale rates.",
    openGraph: { type: "website", siteName: "Agarwal Wholesale", locale: "en_IN", images: ["/icons/icon-512.png"] },
    // rates are for shops we know, so there is nothing here for a search engine
    robots: { index: false, follow: false },
  };
}

/** The wholesale address's own header, tab bar and footer. The root layout uses it there instead of the shop's. */
export async function WholesaleFrame({ children }: { children: React.ReactNode }) {
  const [{ user, shop, buys, staff, mode, phone }, seller] = await Promise.all([wholesaleViewer(), taxProfile()]);
  const shopSite = getEnv().APP_ORIGIN;
  const chrome = {
    user: user ? { name: user.name, phone: user.phone, email: user.email } : null,
    shopName: buys && shop ? shop.name : null,
    staff,
    links: [{ href: shopSite, label: "Agarwal Online" }, ...(staff ? [{ href: `${shopSite}/admin/wholesale/bill`, label: "Wholesale workspace" }] : [])],
  };
  const call = phone || seller.phone;
  return (
    <DraftProvider shopId={buys && shop ? shop.id : null}>
      {staff && mode === "testing" && <p className="ws-preview">Testing: everything made now is marked TEST and will be cleared.</p>}
      <WholesaleHeader {...chrome} />
      <main id="main" className="ws-main">
        {children}
      </main>
      <footer className="ws-footer">
        <p>
          <strong>{seller.legalName}</strong>
          <br />
          {seller.address}
          {seller.gstin && (
            <>
              <br />
              GSTIN {seller.gstin}
            </>
          )}
        </p>
        <p>
          {call && (
            <>
              <a href={`tel:+91${call}`}>Call {call}</a>
              <br />
            </>
          )}
          <a href={shopSite}>Agarwal Online</a>
        </p>
        <p>
          <a href="/p/terms-and-conditions">Terms</a> · <a href="/p/privacy-policy">Privacy</a>
        </p>
      </footer>
      <WholesaleTabs {...chrome} />
    </DraftProvider>
  );
}
