import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./playful.css";
import "./studio.css";
import "./shop.css";
import "./staff.css";
import "./wholesale.css";
import { PlayfulFx } from "@/components/playful";
import { NavProgress } from "@/components/nav-progress";
import { Suspense } from "react";
import { after, connection } from "next/server";
import { perf } from "@/lib/perf";
import { Header } from "@/components/header";
import { SiteFooter } from "@/components/site-footer";
import { liveAreaNames } from "@/lib/commerce/areas";
import { AdaptiveShell } from "@/components/adaptive-shell";
import { currentLocale } from "@/lib/i18n";
import { anyOnOffer, catalogCategories, catalogSections } from "@/lib/catalog/queries";
import { currentUser } from "@/lib/auth/session";
import { staffHome, staffRoleOf } from "@/lib/auth/permissions";
import { cartFor } from "@/lib/commerce/service";
import { BasketProvider } from "@/components/basket";
import { FreshOnReturn } from "@/components/fresh-on-return";
import { KeyboardAware } from "@/components/keyboard-aware";
import { ServiceWorker } from "@/components/service-worker";
import { pushPublicKey } from "@/lib/push/service";
import { getEnv } from "@/lib/env";
import { shopSettings } from "@/lib/settings/shop";
import { cornerVars, themeOf, themeVars } from "@/lib/settings/themes";
import { Analytics } from "@/components/analytics";
import { TallyFrame, tallyMetadata } from "@/components/tally-frame";
import { onTallySite } from "@/lib/tally/host";
import { WholesaleFrame, wholesaleMetadata } from "@/components/wholesale/frame";
import { onWholesaleSite, wholesaleUrl } from "@/lib/wholesale/host";

const display = localFont({
  src: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-jakarta",
  display: "swap",
});

// a function, not a constant: the site's address comes from the environment at request time, and the
// title and description from Customize → Shop front
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  if (await onTallySite()) return tallyMetadata();
  if (await onWholesaleSite()) return wholesaleMetadata();
  const front = await shopSettings("storefront");
  return {
    // resolves the relative canonical and share-image links pages set
    metadataBase: new URL(getEnv().APP_ORIGIN),
    title: {
      default: front.seoTitle,
      template: "%s | Agarwal Online",
    },
    description: front.seoDescription,
    // the app's name and look once it is added to an iPhone's home screen (Chrome reads app/manifest.ts)
    appleWebApp: { capable: true, title: "Agarwal", statusBarStyle: "default" },
    // the WhatsApp/Facebook link preview; product pages swap in their own photo
    openGraph: {
      type: "website",
      siteName: "Agarwal Online",
      locale: "en_IN",
      images: ["/icons/icon-512.png"],
    },
  };
}
export const viewport: Viewport = {
  themeColor: "#0f172a",
  colorScheme: "light",
  // the safe-area insets the pinned bars pad for are only reported when the page claims the whole screen
  viewportFit: "cover",
};

/** The shopper's stored basket, and the server's clock just before it was read: a save confirmed after that isn't in it. */
async function storedBasket(userId?: string) {
  const at = Date.now();
  const lines = userId ? await cartFor(userId) : await (await import("@/lib/commerce/guest-cart")).guestCartLines();
  return { at, lines };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Every page is drawn for each visit anyway (the basket and sign-in come from cookies). Saying so
  // first stops a build from drawing pages ahead, so it needs neither the database nor the settings:
  // the Docker image (Dockerfile) is built without either.
  await connection();
  // how long this page took, how much of it the database, and whether the copy was just started
  // (src/lib/perf.ts); written after the response has gone, so it adds nothing to the wait
  const pageDone = perf.page();
  if (pageDone) {
    try {
      after(pageDone);
    } catch {
      // not inside a request (a build's prerender): nothing to time
    }
  }
  // the Tally address (src/app/tally) has its own header, and nothing of the shop around it
  const onTally = await onTallySite();
  // and so has the wholesale one (src/app/wholesale)
  const onWholesale = await onWholesaleSite();
  const [locale, categories, sections, user, areas, onOffer, front, trade] = await Promise.all([
    currentLocale(),
    catalogCategories(),
    catalogSections(),
    currentUser(),
    liveAreaNames(),
    // "Offers" and "Deals" only when something really sells below MRP
    anyOnOffer(),
    shopSettings("storefront"),
    shopSettings("wholesale"),
  ]);
  // the colours the owners picked in Customize → Shop front (src/lib/settings/themes.ts)
  const theme = themeOf(front.theme, front);
  const staffRole = staffRoleOf(user?.roles ?? []);
  // staff aren't counted: their clicks would read as shoppers
  const gaId = staffRole || onTally || onWholesale ? undefined : getEnv().GA_MEASUREMENT_ID;
  const { at: basketAt, lines: basket } = await storedBasket(user?.id);
  return (
    <html
      lang={locale}
      className={display.variable}
      data-scroll-behavior="smooth"
      // the playful skin (src/app/playful.css); delete this line for the classic look
      data-look="playful"
      // the studio look (src/app/studio.css); delete this line for the First Bench colours
      data-theme="studio"
      // light-coloured buttons carry dark words (shop.css)
      data-fill={theme.action ? "" : undefined}
      style={{ ...themeVars(theme), ...cornerVars(front.corners) } as React.CSSProperties}
    >
      <body>
        <PlayfulFx />
        {/* reads the search params, so it waits for them rather than holding up the page */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {/* keeps Chrome's install offer for the Get the app page, whichever page it fires on */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'addEventListener("beforeinstallprompt",function(e){window.__installPrompt=e});addEventListener("appinstalled",function(){window.__installPrompt=undefined;window.__appInstalled=true})',
          }}
        />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <KeyboardAware />
        <FreshOnReturn />
        {!onTally && !onWholesale && <ServiceWorker account={user && pushPublicKey() ? user.id : null} signedOut={!user} />}
        <BasketProvider
          at={basketAt}
          lines={Object.fromEntries(
            basket.map((line) => [
              line.variantId,
              { quantity: line.quantity, pricePaise: line.pricePaise },
            ]),
          )}
        >
          {onTally ? (
            <TallyFrame user={user}>{children}</TallyFrame>
          ) : onWholesale ? (
            <WholesaleFrame>{children}</WholesaleFrame>
          ) : (
            <AdaptiveShell
              staffRole={staffRole}
              staffUser={user && staffRole ? { name: user.name, phone: user.phone, email: user.email } : null}
              locale={locale}
              wholesale={trade.mode !== "off"}
              header={<Header locale={locale} categories={categories} sections={sections} offers={onOffer} />}
              footer={
                <SiteFooter
                  locale={locale}
                  categories={categories}
                  areas={areas}
                  offers={onOffer}
                  signedIn={Boolean(user)}
                  workspace={user ? staffHome(user.roles) : null}
                  wholesaleHref={trade.mode === "live" && trade.open ? wholesaleUrl() : null}
                />
              }
              staffFooter={<SiteFooter locale={locale} categories={categories} areas={areas} compact />}
            >
              {children}
            </AdaptiveShell>
          )}
        </BasketProvider>
        {/* reads the search params for its page views, so it waits for them rather than holding up the page */}
        {gaId && (
          <Suspense fallback={null}>
            <Analytics id={gaId} />
          </Suspense>
        )}
      </body>
    </html>
  );
}
