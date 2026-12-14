# Implementation status

This ledger describes the launch-first implementation. The complete website flow is present; provider-backed production acceptance still depends on credentials and operating decisions.

## Governance and access

- Four fixed roles are enforced on the server: customer, delivery, admin and super-admin.
- Better Auth provides MongoDB-backed customer phone OTP, staff email/password authentication, signed cookies, session lifecycle and endpoint rate limiting. Existing credential hashes migrate into Better Auth accounts on first staff sign-in.
- Super Admin can create, edit, deactivate and reassign staff, revoke all staff sessions and inspect the visible permission matrix.
- Product, price and large stock changes, stock removals by staff and deletes use independent approval, rejection reasons, stale-value protection and scheduled publication.
- Searchable audit history records staff, access, configuration, inventory, delivery, evidence and refund actions. Sensitive fields are recursively redacted in logs and the UI.
- Active Better Auth sessions, ownership and permissions are checked for every protected page, action, route and chat poll. The legacy session fallback was removed on 2026-09-23; Better Auth is the only session source.

## Customer website

- Responsive home, catalog, product, basket, checkout, payment, order tracking, profile, address, wishlist and notification journeys.
- Catalog and navigation are in English only (since 2026-11-12, see "English only" below); search still matches Marathi words. Homepage collections use catalog, inventory and customer purchase data.
- Saved addresses can be created, edited and deleted. Reorder revalidates live variants, availability and price before adding items.
- Authenticated invoice downloads and customer-owned complaint, evidence, support and return/refund flows are implemented.
- COD and Razorpay share transaction-safe inventory reservation, idempotency and immutable order snapshots.

## Store operations

- Category, product, variant, image and inventory management with approval boundaries and inventory history.
- Authenticated JPG/PNG/WebP upload path with signed Cloudinary storage and an ignored local mock adapter. Photos are shrunk in the browser (1600px JPEG) before upload; the server takes up to 3.5 MB (4 MB server-action body limit). Product photos never expire; other evidence follows `EVIDENCE_RETENTION_DAYS`.
- Packing quantities, substitutions and photographs; scoped delivery assignment, attempt reasons, delivery evidence and OTP completion.
- The packing checklist shows the customer's "If an item is unavailable" choice and opens as it was last saved. A line packed short needs a word about the rest: not available, the substitute packed at the same price (a product's name; notes like "none" or "1 short" are refused), or both with a count. Once every line has one, the order follows what was packed: each line keeps what was ordered and reads "Not available – not charged" or "Substituted with …" on the customer's, staff and rider's order pages and the invoice; stock set aside for units that didn't go in goes back on sale, and staff are asked to fix the stock count for them (and for substitutes); a cash-on-delivery bill is worked out again (offer recalculated on the terms saved at checkout, delivery fee kept), so the rider collects the new total; and the customer is told. An order paid online keeps its bill and payment as they are: the shortfall is recorded on the order, the owners are told what is owed, it sits on their work queue ("Refunds owed for items not packed") until a refund is made from the Refunds page, and the order pages and invoice say once it has been. A checklist finished under the older rules needs one more save before "Mark packed". Only confirming and completing an order message the customer; picking, packed and ready are the shop's own steps.
- Staff can cancel an order until it leaves the shop (reason required; its stock and offer are freed once), send a delivery that didn't go through out again or close it as returned to shop, and change or remove the rider before the delivery starts or after a missed attempt. A rider whose order is taken off them gets a message to bring the parcel back, and deliveries that didn't go through have their own filter and work-queue row on the dashboard. Orders still holding an online payment are never closed from the order page: the refund is handled separately on the Refunds page first, and a cancelled order whose online payment came in late says so, with who refunds it.
- COD collection, handover, discrepancy tracking and resolution stay separate from delivery status.
- Return progress and partial/full refunds are recorded through provider-aware state, audit and customer notifications. Webhooks reconcile Razorpay payment and refund events.
- Persistent support chat polls an authenticated route, with sequence-based replay, retry deduplication, receipts, typing, assignment and internal notes.

## Reporting and operations

- Date-filtered sales, gross/net revenue, refunds, order/payment status, top product, service area, low-stock and delivery performance views.
- Admin customer views mask phone numbers and expose only operational purchase context.
- Seeded analytics are labeled fictional in the UI.
- Structured JSON logging redacts sensitive keys. Environment startup validates grouped provider variables and retention settings.
- Reservation expiry, scheduled approvals and evidence/notification/audit retention have runnable job scripts.

## Provider boundary

- Razorpay, Cloudinary, SMS and Atlas Search have production-shaped configuration points.
- Without credentials, payments do not claim live processing, uploads use local mock storage, OTP uses the development mock only when explicitly enabled, and search uses a bounded MongoDB fallback.
- Live merchant, SMS and Cloudinary acceptance must be completed with the operator's own accounts before launch.

## Design system (September 2026 · "First Bench")

- Current direction, picked by the store owner as option 02 of ten in a theme studio: **First Bench** — white space and 1px hairlines instead of shadows, school navy `#1e3a8a` for every action (buttons, icons, links, discount tags, steppers), slate `#0f172a` for text and dark surfaces, and exactly **one** highlight, amber `#fbbf24`, spent on the headline highlight, the hero button, the eyebrow square, coupon chips, badges and the basket bar. Pale amber `#fef3c7` carries the second offer card, cool grey `#f5f6f8` the wells, search field and chips. (An "amber only for savings" pass on 2026-10-04 was reverted the next day: the owner prefers the yellow.)
- Signature details: a dark ink announcement strip carrying the amber coupon chip; a split hero where the photo holds the right edge under a fade mask with a faint dot grid behind the copy; the delivery and payment facts rendered as hairline-divided cells; product cards as hairline boxes with a navy ticket-shaped discount tag (notched left edge), an outlined navy ADD that becomes a solid navy stepper, and a price row ruled off with a hairline.
- A six-agent audit of the re-theme (landing, catalogue and product, basket and forms, contrast, responsive, Marathi) raised 48 findings; the confirmed ones are fixed. The substantive ones were a leftover espresso `--warning` brown still tinting notices and rating stars, a navy focus ring that was invisible on the dark announcement strip at 1.72:1, placeholder text at 3.04:1, control borders at 1.74:1 against the 3:1 the guidelines ask for, touch targets of 32 to 36px on phones, the sticky basket bar sitting on the footer's last row, the promo form's button dropping below the field once a code was rejected, and the savings line inheriting link navy instead of success green.
- It replaced "Paper & Ink, warmed" (Instrument Serif on oat with espresso and marigold), which had been the approved look since 19 September. The swap was almost entirely a `:root` token diff plus the font change, which is what the stylesheet was built for.
- One token-based stylesheet, `src/app/globals.css`. Base colours are a handful of tokens; tints, shades, neutrals, the staff shell and the focus ring derive from them with relative colour syntax and `color-mix()`. Every page styles itself through the same semantic classes, so account, checkout, staff and admin screens follow the storefront automatically.
- Header: wordmark, compact search, delivery area, sign-in and basket on the first row; a second row lists a fixed set of aisle groups whose labels come from the catalogue (scrolls horizontally on tablets, hidden on phones where the bottom tab bar has Aisles); the offer strip shows the free-delivery threshold and the live welcome code from the promotions collection. Footer links are generated from the catalogue.
- Fonts are self-hosted through `next/font/local`: Plus Jakarta Sans for everything Latin (headings 700-800 with tracking -0.025em, body 400-600). Mukta, for Devanagari, was dropped on 2026-11-12 when the site went English only; Marathi typed into search shows in the phone's own font.
- Guests can add to basket from product pages; basket lines use a quantity stepper with remove; checkout is a two-column form with a sticky order summary. Home and catalog copy is English (it followed a language cookie until 2026-11-12).
- Polish pass (same day): hero photo shown at near-full strength under a graded espresso scrim instead of a flat wash; aisle and product photos share one muted grade (`saturate(.85)`, product photos multiply-blended into the sand art box with an inset hairline) so mixed stock photography reads as one set; wishlist hearts appear on hover on pointer devices; section headings carry the other-language subtitle on the same baseline; catalogue filters sit between hairlines instead of in a box; footer column labels are small caps; nav, top strip and footer text use the derived ink tones rather than hard-coded hex.
- Quick-commerce patterns (borrowed from Zepto, Blinkit and Instamart, keeping our palette): delivery promise over the area in the phone header; search box cycles example queries; offer and delivery banners sit directly under the header (a swipe rail on phones); phone aisles are a four-column tile grid and phone product sections are swipe rails; the editorial hero is desktop-only; product cards use an outlined ADD that becomes an in-place ink stepper (`QuickAdd` calls the quick-add and set-quantity actions directly); a sticky "N items · total · View basket" bar (`CartBar`) appears on phones whenever the basket has items, except on basket, checkout and staff routes. Discount tags stay marigold, the equivalent of Blinkit's yellow tags.
- Customer sign-up now asks for the password twice and can reveal it. The confirm field blocks submission natively through `setCustomValidity`, and `verifyOTPAction` re-checks the match on the server because the client is not the authority. Every password box in the auth form carries a reveal toggle with an `aria-pressed` label. The customer minimum moved from 12 characters to 8, which matches the NIST SP 800-63B floor for user-chosen passwords. Staff passwords were kept at 12 at first, then lowered to 8 on 2026-09-23 at the owner's request, so every account now uses the same 8-character minimum.
- Sign-in accepted only one spelling of the local origin. `checkOrigin` compared the request's `Origin` header to `APP_ORIGIN` as an exact string, so with `APP_ORIGIN=http://127.0.0.1:3000` every auth action failed from `http://localhost:3000` — the URL Next prints on startup — and the masked message read "Unable to sign in. Please try again later." `src/lib/auth/origin.ts` now treats `localhost` and `127.0.0.1` as the same host **only when the configured origin is itself loopback**, and Better Auth's `trustedOrigins` gets both spellings. `env.ts` requires a production origin to be https, so a deployment can never reach that branch; `tests/origin.test.ts` covers the cross-site cases including a host that merely contains the configured one.
- End-to-end coverage: `tests/e2e/journey.spec.ts` drives the whole flow in one pass — sign up with OTP, search, add to basket, raise the quantity with the stepper, apply a promotion code, save an address, check out on cash, then confirm, pick, pack, assign, deliver with the customer's code and reconcile the cash. It also watches the browser and fails on any console error, page error, failed request or 5xx response, and writes full-page screenshots of every populated screen when `SHOT_DIR` is set. The per-surface specs start from empty fixtures, so this is the only test that exercises populated lists, tables and status strips.
- Structural pass across all 40 pages (September 2026). The theme was right but page structure was not, so the site now shares seven primitives in `src/components`: `PageHeading`, `EmptyState`, `StatTiles`, `FilterBar`, `DataTable` and `StatusPill`/`StatusStrip` (a `NavTiles` grid existed until the staff overview stopped repeating the workspace menu). Each maps onto CSS that already existed rather than introducing new class names.
- Three competing page headers became one. Sixteen pages used `workspace-heading`, cart and checkout used `section-heading` as a page title, and thirteen dropped a bare eyebrow and `h1` into the container with no wrapper. `.section-heading` now does only its real job, titling sections inside a page. The admin order detail, which had no heading block at all, gained one.
- `/admin` rendered its whole order list into the DOM twice and hid one copy with a media query. `DataTable` renders once and the rows themselves become cards below 900px, which also stopped the other admin tables scrolling sideways on a phone and gave them all a `<caption>` and `scope="col"`.
- `/admin/products` was 522 lines because it re-implemented `/admin/categories`, `/admin/products/new` and `/admin/inventory` inside itself, including a byte-identical movements table. It is now 245 lines and each sibling owns its job; the `CatalogAdminNav` sub-nav that already linked all four gained an active state, and the workspace menu keeps "Catalog & stock" highlighted across them.
- `/super-admin` put six unrelated concerns under a single heading in two indistinguishable grids. Each now stands as its own panel with its own heading, and the delivery rules sit beside the service areas they govern.
- Empty states: twenty-three were ad-hoc, several were raw text nodes and several lists had none. All now use the `.empty-state` shape with the `.empty-icon` hook that previously had exactly one consumer.
- Status pills gained tone variants from the existing `--success-bg` / `--warning-bg` / `--danger-bg` tokens, so "Cancelled" no longer looks identical to "Delivered", and the four-part order strip now names its dimensions for screen readers.
- The confirm dialog in `ActionForm` was `aria-modal` but mouse-dismissable only. It now takes focus on open, traps Tab, closes on Escape and returns focus to the trigger, with a test covering it.
- All hand-rolled `₹{paise / 100}` formatting is gone in favour of `formatPrice`, and the repeated Asia/Kolkata timestamp expression is now `formatIst`.
- Landing page (September 2026 rebuild, after studying BigBasket, Swiggy Instamart and Tesco at 1440px): none of them uses a full-screen editorial photo hero, because it pushes every shoppable element below the fold. Ours was doing exactly that, so the hero became a compact **welcome band** carrying the things a first-time visitor actually needs: what the shop is, a live countdown to the same-day cutoff, and an inline PIN serviceability check that works without JavaScript. A four-photo mosaic keeps the editorial tone without eating the screen. Measured on a 1440x900 desktop, categories went from zero visible in the first screen to six, the first category moved from 1167px to 750px, and the first product from 1928px to 1654px; a 1366x768 laptop also shows six.
- Landing page order: welcome band, delivery and payment facts, all 11 aisles, offers, Buy it again (returning customers), Popular in the shop, Biggest savings, New in store, Picked for you, store note. Aisles come before offers because the marigold top strip already advertises the live code on every page.
- Everything on the landing page is derived from stored data rather than written copy: offer headlines are built from each promotion's discount type, value and minimum; the savings rail is sorted by real MRP-versus-price margins; "Popular in the shop" uses the catalogue's bestseller flag; the delivery areas come from the ServiceArea collection. The store has no published reviews and few orders, so there are deliberately no "customers served" claims, and a product card shows its rating only once three verified reviews exist; one or two say little.
- The countdown (`DeliveryPromise`) reads the wall clock in Asia/Kolkata on both server and client via `minutesUntilCutoff`, so it is correct whatever timezone the host runs in, and re-syncs after mount so hydration never mismatches. Past the cutoff it switches to the tomorrow message in the warning style.
- Aisle tiles are one uniform treatment at every breakpoint: square art over a bilingual label, photo where the catalogue has one and a clay icon on sand where it does not. That replaced a featured/more split with overlay captions and removed about twenty lines of phone-only overrides.
- Mobile-first: sticky search header, bottom tab bar, wrapping facts row, two-column product grid at 375px, 44px touch targets, `prefers-reduced-motion` and print styles.
- Customer sign-up stores the chosen password as a Better Auth credential record directly (the previous session-bound `setPassword` call always failed with `Unauthorized`); masked authentication errors are logged as `auth.unexpected-error`. The Playwright customer helper follows the real sign-up / OTP flow and the suite runs green on desktop and mobile.
- Light appearance only, by the owner's choice (2026-10-05): no dark mode. `prefers-contrast: more` turns hairlines into 3:1 boundaries and darkens grey text. The phone tab bar labels every tab and keeps each in place; with a basket it steps aside while scrolling down.
- Not yet done: `next/image` optimisation for remote photos (images stay `unoptimized`).

## Deferred scope

Coupons, GPS tracking, route optimization, push notifications, advanced BI, custom permission builders, Super Admin 2FA and production-credential validation are outside this launch-first version.

## Verification policy

The repository contains focused integration coverage for authentication, role boundaries, money, inventory concurrency, approvals, complaints/returns, wishlist, reorder and refunds. Playwright covers full customer, staff, governance, desktop/mobile and automated WCAG A/AA flows. The final verification commands and latest executed results are recorded in the task handoff and README; physical iOS/Android and human assistive-technology review remain launch activities.

## Staff workspace inside the storefront (September 2026)

_Superseded by "Staff workspace: own header, search and grouped menu (October 2026)" below: staff pages now have their own header._

- Staff pages use the same header and footer as shoppers. The dark sidebar shell is gone; `AdaptiveShell` adds a light workspace menu beside the page (a sticky column on desktop, a chip row under 900px), built from the signed-in role rather than the URL, so an owner sees both "Run the store" and "Owner" groups everywhere.
- Owners and admins open on `/admin`: greeting, quick actions, the work queue (its order rows link to filtered order lists; owners also see approvals and refunds), today's orders and sales against yesterday (IST day), the order list with step filters, and a low-stock shelf.
- `/super-admin` is now Store settings: delivery rules, service areas, the stock-approval limit, search synonyms and connected services.
- Staff type money in rupees. Inputs named `…Rupees` are converted once by `formWithPaise`/`paiseFromRupees` in `src/lib/display.ts` at the action layer; services and the database still work in paise.
- Staff sessions no longer end after 12 hours; everyone gets the 30-day session.


## Staff pages: admin UX pass (September 2026)

Researched against Shopify Polaris (index tables, settings layout, badges), GOV.UK Design System (text inputs, error messages), and Nielsen Norman Group (data tables, confirmation dialogs, dashboards), then applied:

- Catalog, stock, categories, staff and offers are tables with search and filters instead of stacks of open forms. Records are edited one at a time: products on their own page (`/admin/products/[id]`), aisles and staff in an `?edit=` panel above the table, and stock in a dialog (`?pack=<id>&mode=add|remove`).
- The order page leads with the next step and why it matters, shows items with the total, and has a tap-to-call link for the customer. The overview has order search.
- Store settings use a two-column settings layout; the cutoff is a time picker and weekly holidays are day checkboxes.
- Money fields are `MoneyInput` (₹ prefix, decimal keypad, no scroll-wheel stepping). Validation errors are rewritten by `plainMessage` to name the field. Confirmation dialogs name the exact action ("Record cash handover?" / "Yes, record cash handover") and are kept for money and publishing.
- The audit trail and per-record history show each code in plain words (`auditLabel`) with the code beside it, relative times with the exact IST time on hover, and filters by kind of activity.
- Offer and approval times typed into `datetime-local` fields are read as IST; before this they were read as UTC on the server.

## Staff workspace: own header, search and grouped menu (October 2026)

- **Own header on staff pages.** `AdaptiveShell` still gets the shop header from the root layout, but on `/admin`, `/super-admin` and `/delivery` (`isStaffPath` in `src/lib/staff/paths.ts`) it renders `StaffChrome` (`src/components/staff-chrome.tsx`) instead. It's loaded with `next/dynamic`, so shoppers never download it. The staff header has the logo with "Store workspace", the workspace search, View shop, an alerts bell and the account menu (with the language switch, since the top strip is gone). There are no aisles, location, wishlist or basket. The shop's `MobileNav`, `CartBar` and `ShopAssistant` don't render there.
- **Workspace search, not products.** `StaffFinder` (`src/components/staff-finder.tsx`) searches a static index (`src/lib/staff/search-index.ts`) of every Store settings field, everyday actions ("Add a product", "Create an offer or coupon") and every staff page. Matching is in `src/lib/staff/finder.ts`, in English and Marathi, and forgives a one-letter typo. Results are filtered by the person's permissions; every page still checks access itself. Typing an order number (`AGS-…`) or a phone number offers "Orders matching…" and "Customers matching…", which open the existing order and customer searches. It works as a combobox: Ctrl K, ⌘K or "/" jumps to it, ↑ ↓ move and Enter opens. Picking a setting scrolls to it, focuses it and lights it for a moment (`HashTarget`, `src/components/hash-target.tsx`).
- **Grouped menu with counts.** `src/lib/staff/nav.ts` (`STAFF_NAV`, `navFor`) groups pages by job: Today, Products, Customers, Money, Schools, Setup and Delivery. Each page is gated by the same permission it checks, not by role. On a wide screen groups fold, Setup starts folded, and the choice is kept in this browser. Counts (orders to confirm, chats waiting, open complaints, packs running low, approvals, a rider's stops) come from `GET /api/staff/counts` (`staffCounts` in `src/lib/admin/work-queues.ts`). That's needed because the root layout doesn't re-render on navigation. It's asked on page changes and when a new order arrives (the new-order sound), with no timer.
- **Phones.** Below 760px staff get their own tab bar (Overview, Orders, Search, Chats, More; a delivery partner gets Deliveries and Account). Search opens a full-screen sheet; More lists every page, the account, View shop, language and Sign out.
- **Overview "Needs you now".** `/admin` lists only the queues with something waiting, oldest first, from `loadQueues` (`src/lib/admin/work-queues.ts`). Each row has one button that opens the oldest item, and a red waiting time once it's late. Clear queues fold into one "All clear" line. The quick-action row became a single "New" menu. The order filters moved to `src/lib/admin/order-filters.ts`.
- **Store settings at a glance.** `/super-admin` opens with a card per area (`settingsHub` in `src/lib/admin/settings-summary.ts`). Each card shows what it's set to now, plus warnings that stop checkout ("No area is switched on", "Nothing to book in …", "No GSTIN yet"). The sections stay on the same page, so every settings action's `revalidatePath("/super-admin")` and old links like `/super-admin#weekly` keep working. Each panel has an anchor for the cards and the search.
- **List pages.** Complaints, reviews and support chats are `FilterBar` + count line + `DataTable`, with one `?view=` panel above the table; their forms and actions are unchanged. Chat states read in plain words (`src/lib/chat/labels.ts`). Customers and Analytics use `FilterBar`. Staff page eyebrows are "Run the store" or "Owner". The Refunds page is untouched.
- **Adding a staff page** means adding it to `STAFF_NAV` and to the search index. `tests/staff-nav.test.ts` and `tests/staff-finder.test.ts` check that every link and anchor exists.

## Schools & quotations (October 2026)

Schools buy in bulk by quotation, not through checkout. Nothing here takes payment or books delivery; an accepted quotation is followed up by the store outside the site.

- **Who sees a product.** Each product has two ticks, Customers (`showToCustomers`, default on) and Schools (`showToSchools`, default off), set on its staff page. Every shopper read goes through `shopperVisible`/`isShopperVisible` in `src/lib/catalog/visibility.ts`, so a schools-only item never reaches the catalogue, product page, basket, checkout, lists or wishlist. The school catalogue is `catalogForSchools`, which takes only a search and an aisle: the audience is never read from the address.
- **School price and GST.** A pack can carry an optional school price (`schoolPricePaise`, before GST, owner-only). Representatives see it as "Expected ₹X + GST (r%)", or "Price on quotation". Products carry a GST rate (`GST_RATES` in `src/lib/tax/gst.ts`: 0, 5, 18, 40, to be confirmed with the CA) and an optional HSN code. The shop's legal name, GSTIN, address, state and quotation terms are in Store settings ("Business and tax details").
- **Schools and representatives** (`src/lib/schools/`). The owner adds a school at `/super-admin/schools`, then adds people who already have an account, or shares the school's join link (`/school/join/<token>`). People who open the link sign in and ask for access, and the owner approves or declines. A representative is an ordinary customer account plus a `SchoolMember` row; sign-in is unchanged. Several representatives per school, and a person may represent several schools. Pausing a school shuts its area; a new link stops the old one.
- **Privacy between schools.** Every representative read and write checks membership (`assertMember`, `schoolContext`). Another school's id behaves as if it didn't exist (not found), so no school sees another's basket, requests, quotations or prices.
- **Shared basket and request.** One `QuoteBasket` per school, shared by its representatives (each line shows who added it). Its `rev` counter refuses a send from a basket someone else just changed. "Ask for a quotation" freezes the items into a `QuoteRequest` numbered `AGSQ-YYYYMMDD-00001` (its own `Sequence` key, apart from order numbers), empties the basket and notifies the owners.
- **Pricing desk** (`/super-admin/quotations/[id]`, `settings:write`). One row per item asked for, starting at the school price or the shop price with GST taken out (`startingUnitPrice`). The owner edits quantity (0 leaves it off), rate before GST, GST rate and HSN, plus a discount (% or ₹, spread over lines by largest remainder), a valid-until date (default 15 days) and a note. Totals update live with the same `quoteTotals` the server stores: tax per rate group, half-up to the paisa, CGST + SGST within Maharashtra and IGST for another state. Sending is held while the sheet has unsaved changes and refused if the draft changed since the page opened.
- **Sending and answers.** Each send freezes a new version with seller and buyer snapshots, so later price or detail changes never alter what a school saw. Representatives get a notification and, if they have a real email address, an email; the owner's message counts emailed, no address and failed. The school opens `/school/quotations/[id]`, prints or saves it as PDF, and either accepts the current, unexpired version or asks for changes with a note; the owner revises and sends the next version. Accepted and closed requests are final.
- **View-only link.** Every quotation request has its own `shareToken`: 24 random characters (`randomBytes(18)`, base64url), unrelated to its `AGSQ` number, date or database id, so one link can't be worked out from another. `/q/<code>` shows the latest sent version to anyone with the link, signed in or not, with print or save as PDF; there are no answer buttons, and the school's notes and the owner's draft never show. Accepting or asking for changes still needs a representative signed in at `/school/quotations/[id]`. The quotation email links to `/q/<code>`, so it opens for whoever it is forwarded to; in-app notifications keep the signed-in page. The share box is on the school's quotation page (once a version is sent) and on the owner's desk, where **Make a new link** (`resetQuoteLink`, audit `quote.link.reset`, the code itself kept out of the history) stops the old link at once. Requests from before links get their code when first shown or sent (`quoteShareToken`). The page is `noindex` and `/q/` is disallowed in `robots.ts`.
- **Checks.** `tests/quote-math.test.ts`, `gst.test.ts`, `quote-form.test.ts`, `visibility`, `tax-profile`, `schools` and `quotes` integration tests, and `tests/e2e/school.spec.ts` (the whole round trip at desktop and phone width, including another school's representative getting "not found").

## School marketplace (October 2026)

The school area became its own marketplace that shops like the store: same navy look, its own header, and one difference at the end. Checkout says **Create quotation** instead of taking payment. Everything about quotations above still holds; only the pages around them changed.

- **Chrome.** `AdaptiveShell` leaves `/school/**` (`isSchoolPath`, `src/lib/schools/paths.ts`) to `src/app/school/layout.tsx`. That layout renders `SchoolHeader`, built on the shop's `.header` grid: logo "for schools", the school being bought for (a switcher for people in several), a search of the school catalogue only (`SmartSearch` pointed at `/school/catalog` and the members-only `/api/school/suggestions`), the account menu with the language switch, and a basket icon counting the school's shared basket. The aisles row is built from `schoolAisles()`, with "Shop for home". Phones get `SchoolTabs`: Home, Aisles, Basket, Quotations, You.
- **Which school.** The page address no longer carries `?s=`. The chosen school is a preference cookie (`ags_school`), set only by `GET /school/use?s=&then=`, which checks membership and only goes on to `/school` pages. `schoolContext(user, wanted, preferred)` uses `?s=` first, then the cookie, then the only school. A stale choice is ignored, while a foreign `?s=` is still "not found". Old links that carry `?s=` (notifications and emails) pass through `/school/use`, so the header and the page agree.
- **Pages.**
  - `/school` is a home like the shop's: welcome band, the basket or a ready quotation beside it, latest quotations, aisle tiles, "Popular with schools" and how it works.
  - `/school/catalog` shows photo cards or a bulk list with quantity boxes. The Cards/List links go through `/school/view`, which remembers the choice in an `ags_school_view` cookie.
  - `/school/products/[slug]` is the product page. It uses `schoolProductBySlug`: only items ticked for schools, and only for representatives. Its title is fixed, so a school-only name can't leak.
  - `/school/basket` mirrors `/cart`: expected subtotal, GST estimated with `estimateQuote` (`src/lib/schools/estimate.ts`, the same rounding as the quotation), and items still to be priced.
  - `/school/checkout` shows who the quotation is for (the School record), an optional needed-by date, a note, and the **Create quotation** button, which is the existing `submitQuoteRequest`.
  - `/school/quote` redirects to the basket.
- **Way in from the shop.** Representatives of an open school (`representsActiveSchool`) get a "For my school" pill in the shop's aisle row, a chip in the phone's top strip, and the account-page tile.
- **The owner shops for any school.** The owner represents no school, yet gets the school marketplace by default: a "For schools" pill and account tile, and "School marketplace" under Schools in the staff menu. `memberships` lists every school for the owner, and `assertBuyer` (used for the basket and "Create quotation") accepts any open school, so the owner can fill a school's basket and send its quotation request, for example when a school phones in its list. Accepting a quotation or asking for changes stays strictly with the school's representatives (`assertMember`). With no schools yet, `/school` offers "Add a school".
- **Demo data.** `scripts/seed.ts` adds 12 more school-only items (answer sheets, long books, chalk, dusters, ID card holders, report card folders, chart paper and more), using similar demo photos where there is one. It also opens 8 more photographed shop items to schools with school prices.
- **Checks.** `tests/school-estimate.test.ts`, `quote-form.test.ts` (school links), the `schools` integration test (remembered choice, foreign choice, paused schools) and the `visibility` integration test (school product pages), plus `tests/e2e/school.spec.ts`: from "For my school" through cards, list, product page, basket and checkout to an `AGSQ` quotation, then the owner's desk and the school's answer.

## Order ratings and feedback (October 2026)

Customers rate an order after delivery; only the shop reads it. Product reviews stay the public ones.

- **One row per order.** `OrderFeedback` (`src/lib/feedback/models.ts`) is keyed by `orderId` and has no customer id: who may write or read it is decided through the order. A row is `rated` (stars, tags, comment, the delivery partner's stars with their name as it was) or `skipped` ("Not now"), which deletes itself after 60 days.
- **The popup.** The header asks `pendingFeedbackOrder` for the shopper's newest delivered order of the last 14 days with no row; staff accounts are skipped. `FeedbackPrompt` opens the sheet about a second after a page settles, only on pages for browsing (`feedbackPromptAllowed` in `src/lib/feedback/rules.ts`), never over another popup. Send saves a rating; closing it any other way saves a skip, so it asks once per order.
- **Zepto-style sheet** (`src/components/feedback-sheet.tsx`). One tap on a star is enough. Then tags that depend on the stars (4–5: what was good; 1–3: what went wrong), stars for the delivery partner when a rider brought it, and an optional comment. A low rating with an item problem links to the complaints form with the order chosen. The stars are radio buttons (`StarInput`), in English and Marathi (`src/lib/feedback/copy.ts`).
- **The order page** shows the stars for a month after delivery and opens the same sheet, then shows the rating and the shop's reply. A rating is final once sent.
- **The owner's page** (`/super-admin/feedback`, `FEEDBACK_PERMISSION` in `src/lib/feedback/access.ts`, the owner for now). A scoreboard for the period (average, count, star bars, most-used tags, each delivery partner's average) from one aggregation, then reading cards: unread 1–2 star ratings first. Reply opens one panel (`?reply=`); the reply is saved once, audited (`feedback.reply`) and sent to the customer as a notification. "Mark 3–5 star feedback as read" never touches a low rating.
- **Product reviews tab.** Every product review, shown or hidden, with Hide / Show again through the existing `moderateReviewAction`. The Reviews page for reported reviews is unchanged.
- **Workspace.** A menu entry with a count, a "Low ratings to read" queue on the overview, and search entries, all on the same permission.
- **Two review fixes.** A review the shop hid stays hidden when its writer edits it (`saveReview` in `src/lib/reviews/service.ts`). The product page shows the average and count of every published review, as the cards do, not of the latest 20.
- **Checks.** `tests/feedback.test.ts`, `feedback-actions.test.ts`, `feedback.integration.test.ts`, `reviews.integration.test.ts`, and `tests/e2e/feedback.spec.ts` at desktop and phone width. Browser tests that deliver an order and keep browsing add a `skipped` row so the popup doesn't cover their pages.

## Product photos (October 2026)

- **One ordered list.** A product's `images` is the order shoppers see; the first is the cover. `image` is kept equal to the first photo, so everything that reads the cover (cards, search, basket, school pages) agrees. `orderedPhotos` in `src/lib/catalog/photos.ts` reads older products (whose cover was the newest upload, listed last) the same way, and `npm run migrate:photo-order` puts their cover first once.
- **The Photos panel** (`src/components/product-photos.tsx`) is on Edit product and Add product: pick several photos at once (each shrunk in the browser and uploaded in turn), add one from an https link, move them with the arrows (or drag on a computer), make one the cover, remove one. Up to ten (`MAX_PHOTOS`).
- **Edit product:** an upload joins the end of the list at once and only becomes the cover when there was none (`storeEvidence`). A new order, removals and links are kept with "Save photo order" (`saveProductPhotos`, audited as `product.photos.update`). The details form no longer reads or writes photos.
- **Add product:** photos are uploaded as `product-draft` evidence (staff-only, gone after 7 days unless used) and sent with the request as `images`. Sending extends them to 60 days; approval creates the product with them in order and turns them into ordinary product photos (public, never expiring). The Approvals page shows them as thumbnails.
- **Checks.** `tests/product-photos.test.ts`, `tests/product-photos.integration.test.ts` and `tests/e2e/product-photos.spec.ts` (both widths).

## Easier to use, round 1 (October 2026)

- **Product page stepper.** `ProductQuantity` (`src/components/quick-add.tsx`) replaces the quantity box and "Add": "Add to basket" turns into − "3 in basket" + with a "View basket" link, through the same optimistic `useBasketLine` as the cards' `QuickAdd`. On phones it sits in the pinned buy bar for a one-pack product.
- **Hearts that remember.** `ProductCard` looks up `savedProductIds()` (`src/lib/engagement/saved.ts`, one query per request through React `cache`) unless the page passes `saved`.
- **Load more.** Search and filters read up to 500 products (`SEARCH_LIMIT`); `/catalog` shows 48 at a time and "Load N more" adds `?page=` (up to 100), so sorting and filters cover everything.
- **Delivery time buttons.** Checkout's slot select is a fieldset of radio buttons grouped by day ("Today", "Tomorrow", a date), each labelled with the full slot for screen readers.
- **Search start panel and voice.** `SmartSearch` shows recent searches (this browser, `ags-recent-searches`, 6 at most, Clear) and the popular hints when the box is focused and empty, and a microphone where the browser has speech recognition (Marathi or English, from the page's language).
- **Packing slip and bill.** `/admin/orders/[id]/slip` is a print-ready slip (who, when, where, tick boxes per line, what to do if an item is missing, cash to collect, signatures); print CSS shows the slip alone. The order page links to it and to the bill.
- **New-order sound.** `OrderAlerts` beside the staff bell (for staff whose counts include orders). Switched on (remembered in this browser), it asks `/api/staff/new-orders?since=` every 20 s for orders waiting to be confirmed. A new one plays a chime made with Web Audio, shows a note with a link, blinks the tab title and, in a background tab, shows a browser notification. The first ask only learns what's already waiting, and the counts are refreshed through `useRefreshStaffCounts`.
- **Stock from a spreadsheet.** `/api/staff/stock-sheet` downloads every pack (`sku,product,pack,on_shelf,count,change,reason`). The Stock page's "Update stock from a spreadsheet" panel reads a filled-in CSV (`src/lib/inventory/csv.ts`; Excel's BOM, quotes, CRLF; formula-safe when written), checks each row against today's stock (`planStockImport`: a Count or a Change, a reason of 5+ letters, never below 0, no repeated SKU, at most 500 rows) and shows the plan; Apply re-reads the sheet and sends each row through `adjustStock`, so big changes and staff lowering a count wait for an owner, and every change is audited.
- **Rider's list.** Each stop shows the address with Call and Map buttons beside its link.
- **Checks.** `tests/stock-csv.test.ts`, `tests/stock-import.integration.test.ts` and `tests/e2e/easier.spec.ts` (both widths), with the slot buttons in `store.spec`/`journey.spec` and the rider's buttons in `journey.spec`.

## Install as an app (October 2026)

Chrome offers **Install** for the shop: the install icon in the address bar on a computer, or **Install app** / **Add to Home screen** in the menu on Android. The app opens in its own window, starting at the home page, with the shop's icon.

- **Manifest** (`src/app/manifest.ts`, served as `/manifest.webmanifest`): name "Agarwal Online", short name "Agarwal", standalone window, the browser-bar colour, and shortcuts to Shop all, Basket and My orders on a long press of the icon.
- **Icons.** A navy square with a white "A" and the amber bar. `src/app/icon.svg` is the browser-tab icon and the master drawing; `public/icons/icon-192.png` and `icon-512.png` are the rounded app icons, `maskable-192.png` and `maskable-512.png` are full-bleed copies with the letter inside the safe zone for phones that cut their own shape, and `src/app/apple-icon.png` (180×180) is for an iPhone home screen (`appleWebApp` in the root layout).
- **Service worker** (`public/sw.js`, registered by `src/components/service-worker.tsx`). It only steps in when a page is opened (GET navigations): the page still comes from the network, and only with no connection at all does `public/offline.html` show instead of the browser's error. Nothing the shop shows is cached, so prices, stock, the basket and sign-in are always live. Sign-in pages and callbacks (`/login`, `/signup`, `/staff/login`, `/auth/…`, `/api/…`) never pass through it, and there is no navigation preload, which would request a one-time sign-in callback twice. To change what it does, edit `sw.js` and bump `CACHE`; browsers pick up the new worker on their next visit.
- **Where it works.** Install needs https, or `localhost` on the PC itself. `npm run phone` uses a self-signed certificate, so phones on the Wi-Fi may not offer install there; the live https site will.
- **Checks.** `tests/manifest.test.ts`: the manifest has what Chrome needs, every icon exists at its stated size, and the worker leaves sign-in alone and stores only the offline notice. Chrome's own check (`Page.getInstallabilityErrors` over the DevTools protocol) reported no problems against the dev server.

## Push notifications (October 2026)

Everything that lands in someone's bell (`notify()` in `src/lib/engagement/service.ts`) is also pushed to the phones and PCs where they turned notifications on, so it arrives even when the shop isn't open. Staff who manage orders (`order:manage`) also get **New order AGS-… · ₹1,240 · 3 items · Kalpana S. · Nagothane · cash on delivery** in their bell and as a push the moment an order is placed (`notifyNewOrder`, called from `createOrder`); tapping it opens the order in the workspace. This adds to the in-page new-order chime, which only works while a staff tab is open.

- **Turning it on.** A "Notifications on this device" card (`src/components/push-settings.tsx`) on `/account` and `/account/notifications#push` (also in the workspace search). Chrome's permission prompt only appears after **Turn on notifications** is tapped. Once on, **Send a test** and **Turn off**. A blocked site gets the way to unblock it; an iPhone is told to add the shop to its Home Screen first (Apple only allows push there).
- **Keys.** Push is off until `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are set (`npm run push:keys` makes a pair; `.env.example` explains). Make the pair once and use the same one locally and on the live site: a new pair means every device turns notifications on again. `VAPID_SUBJECT` is optional; the live https address is used when it's blank.
- **Sending.** `src/lib/push/web-push.ts` encrypts each message for the one browser that subscribed (RFC 8291, aes128gcm) and signs the request with the VAPID key (RFC 8292), with nothing but `node:crypto`; no push library or paid service. Push services only see ciphertext. Sends go only to the browsers' push services (Google, Mozilla, Microsoft, Apple); any other address is refused when a device is saved. A service that answers 404 or 410 (the browser unsubscribed) makes the device be forgotten.
- **After commit.** `notify()` schedules the push with Next's `after()`, so it goes out once the response is done and any transaction has committed; a notification from a rolled-back transaction is never found, so nothing is sent for it. Outside a request (scripts, tests) it waits for the transaction's session to end.
- **Devices** (`PushDevice`, `src/lib/push/models.ts`): one row per browser (its push address and keys, a label like "Chrome on Android"), at most 8 per person. A browser belongs to whoever turned it on; when someone else signs in on it, `ServiceWorker` turns its notifications off there, so a shared phone never shows one person's updates to the next.
- **Service worker** (`public/sw.js`) shows the message with the shop's icon and a monochrome status-bar badge (`public/icons/badge-96.png`); a tap brings the shop forward on that page.
- **Checks.** `tests/web-push.test.ts` matches RFC 8291's worked example byte for byte, decrypts a message as a browser would, verifies the VAPID signature and the push-service allow-list. `tests/push.integration.test.ts`: saving and refusing devices, encrypted sends to each device, forgetting gone ones, sending only after commit, and new-order notices to order staff only. `tests/e2e/push.spec.ts`: the card at both widths. A real Chrome also received a real push through Google's service and decrypted it to the exact message.

## Phone and layout audit fixes (October 2026)

Every page was checked at four sizes: Pixel 7, a 360×640 phone, a Pixel 7 turned sideways and desktop. The fixes:

- **Staff tables on phones** (`DataTable`, 760px and below; it was 900px):
  - the first column is the card's title;
  - the other cells sit two to a row, with the label above the value, so a long value can't run over its label ("PRODUCT", "ITEM", "DELIVERY");
  - pills keep their natural width;
  - a cell with a form or a note spans the card;
  - a phone turned sideways or a small tablet keeps the real table.
- **Long owner lists:**
  - Products and Stock list 30 at a time, with "Show 30 more" (`ShowMore` and `rowsShown` in `src/components/show-more.tsx`), and the filters are kept;
  - Analytics "Low stock" shows the lowest ten and links to the Stock page.
- **The phone's More sheet:**
  - it opens with "View shop" and quick tiles (Overview, Add product, Stock, Store settings), each shown only to those allowed;
  - the menu's groups fold (`<details>` in `StaffNav` variant "sheet"), with the current page's group open;
  - the staff header on phones has the shop icon too.
- **Store settings on phones:** each section shows its intro and an Open button (`SettingsFold`). Its forms appear when opened, or when an address points inside the section, as the summary cards and the workspace search do. Wider screens show everything open.
- **Staff pages at 761–900px** no longer scroll sideways: the menu strip no longer uses negative margins.
- **Sideways phones** (`orientation: landscape` and `max-height: 500px`):
  - the shop header scrolls away;
  - a product's photo sits beside its name and price;
  - the support chat fills the screen.
- **Overlaps:**
  - the price no longer runs under ADD on narrow product cards;
  - the product page's pinned box wraps at large text sizes and with a school quantity box;
  - the assistant button sits above a pinned "Buy this board";
  - the school pill stays inside its column;
  - the packing checklist's title wraps inside its box;
  - the quotation's GST box scrolls inside itself on phones.
- **Wrong or confusing words:**
  - the order tracker highlights the step the order is at, not the next one;
  - the family tab shows money paid ahead;
  - the staff chat no longer shows the customer's prompt;
  - shoppers no longer see a setup message on the address page;
  - analytics shows payment methods in words;
  - the staff order's empty timeline says so;
  - the packing slip separates the item and its pack;
  - delivery times don't break before "PM" (`noBreakTimes`);
  - the new-order sound switch is a speaker, not a second bell;
  - the empty basket and "Access restricted" page are in Marathi.

## Bill styles (October 2026)

Customize → Bills has a **Bill style** choice. Modern, the open layout bills had before, stays the default. The three classic Indian boxed styles are Parchment ledger, Marathi and English, and Shree festive. A **kaccha bill** (the estimate staff print before delivery) is always boxed: the chosen style, or a plain cream one under Modern, with a red dashed "Estimate · not a bill / not a tax invoice" banner and no GST columns. Only the layout changes. The kind of bill (cash memo, tax invoice, tax invoice-cum-bill of supply, estimate), its number and the GST worked out of GST-inclusive prices are the same as before.

- **The box** (`src/lib/documents/invoice-boxed.ts`, called from `renderInvoice` in `invoice.ts`):
  - Top: the heading in capitals, with "Original for recipient" on taxed kinds. Then the shop centred, with its GSTIN on taxed kinds. Then the billing details beside the bill facts: number, date, valid until, order, place of supply, reverse charge, payment, and the bill it replaces.
  - Items: Sr., Item (pack beneath), HSN, Qty, List price, Disc., Tax % and Amount. List price is the MRP when it is higher than the price, and Disc. is the difference times the quantity. HSN and Tax % show on a tax invoice only; a kaccha bill has Rate instead. The ruled columns run down to the foot of the page, and on a phone screen HSN, List price and Disc. are hidden.
  - Under the items: Total (items, offer and delivery beside it), the total in words, and the "Sale @0% = … | Sale @18% = …, CGST = …, SGST = … | Total taxable = …, Tax = …" line from `inclusiveTax`. Then the savings line when MRP is switched on, the notes about unavailable items and refunds, and the legal line.
  - Foot boxes: terms ("E. & O.E." plus the shop terms), bank and UPI, and "For <shop>" with the signature line.
- **The styles:**
  - **Ledger:** khaki paper, serif headings and a round logo box.
  - **Marathi and English:** cream paper with saffron lines. It shows:
    - every label in both languages, from a map in the same file
    - each item's Marathi name from the product (`lineFacts` now returns `nameMr`)
    - the total in Marathi words (`rupeesInMarathiWords` in `src/lib/money-words.ts`: one word for each number up to 99, then शंभर/-शे, हजार, लाख and कोटी)
    - the shop's Marathi name, from a new Bills setting
  - **Shree festive:** a marigold toran, ॥ श्री ॥, शुभ / लाभ beside the name, a maroon frame, and an optional greeting at the foot (a new Bills setting, to change by season).
- **Paper:** the page size follows the Paper setting.
  - A4 and A5 print one page for a usual order, with "Page n of N" in the bottom margin (Chrome 131 or later) and the header repeated on later pages.
  - Receipt paper always uses the narrow receipt layout.
  - Paper colours are printed exactly (`print-color-adjust: exact`).
- **Bank and UPI** (Bills → "Bank and UPI details", off by default): the account name, bank, account number, IFSC and UPI ID filled in under School quotations, so they are entered once. Shown on Modern bills too; never on a kaccha bill.
- **Previews:** Customize → Bills shows a **Bill styles** panel (`_settings/bill-styles.tsx`). Each style, and the kaccha bill, is a live thumbnail drawn from a sample order by the real bill code, in a sandboxed `srcdoc` iframe. The style in use is framed. Each card opens its full-size preview (`/api/invoices/sample?style=<style>`, or `?kind=estimate`), and **Use this style** saves that style alone (`billStyleAction` → `saveBillStyle`, audited as `customize.bill`). The main button, "Preview the bill in use", opens the saved style. The sample order is built once in `src/lib/documents/sample-bill.ts` for the thumbnails and the preview route. Before this panel, the only preview button showed the saved style (Modern), so the new styles were easy to miss.
- **Checks:**
  - `tests/invoice.test.ts`: each style, the cash memo, the kaccha bill, bank details only when filled in, escaping, receipt paper.
  - `tests/money-words.test.ts`: Marathi words. `tests/shop-settings.test.ts`: the new defaults.
  - Every style was printed to PDF in Chromium. A4 and A5 bills of five lines fill exactly one page, and a 45-line bill runs to three.
- **Still to check:** the Marathi labels and number words, by a Marathi speaker.

## Providers: other shops' items (October 2026)

Other local shops can supply items that Agarwal sells. Unless a provider is switched to its own bills (below), Agarwal stays the only seller: one basket, one bill in its name, its riders and its cash; the owner settles with each shop separately. Shoppers see only the shop's name and town.

- **Record:** `Provider` (`src/lib/providers/models.ts`): name, town, a slug, status `pending` / `active` / `declined`, and staff-only phone and notes. Its writes empty the shop cache.
- **Who adds and decides** (`src/lib/providers/service.ts`): anyone with `catalog:write` adds one; an owner's is live at once, staff's waits and the owners are told. Owners (`approval:review`) approve or decline (with a reason; whoever added it is told). Adding a shop that's already there (same name and town, any capitals) finds it instead.
- **Listing:** Add and Edit product have a "Provided by" picker (`provider-picker.tsx`): our own stock, a provider, or "Add a new provider", typed in the same form. `Product.providerId` is optional; none means our own stock. A product whose provider still waits can't be published ("Approve the provider … first"), so an item never shows as our own by mistake.
- **Shoppers see** an approved provider only: a shop-icon line on cards, school cards, basket tiles and basket lines (`provider-line.tsx`), and "Provided by" and "Sold by" rows heading Product info on the product pages. On phones the product photo now comes first, then the name.
- **Orders** keep `providerId`, `providerName` and `providerTown` on each line at checkout, so a rename later doesn't change history. They show on the customer and staff order pages; the packing slip groups lines by shop ("Our shelves", then "From …").
- **Staff:** `/admin/providers` (a tab beside Categories, in the workspace search), a provider filter on Products, "Sales by provider" (delivered orders) in Analytics, and a "Provided by" column in the order-lines export.
- **Policies** (2026-10-31.1): Terms say such items are still sold, billed, delivered and refunded by Agarwal; Privacy says those shops don't receive customers' details.
- **Not built:** provider pages, contact details or a catalogue filter for shoppers; provider logins; an agreed price per provider. A provider can now bill in its own name: see "Providers' own bills" below.

## Pack settings, removing stock and deleting (November 2026)

The Packs and prices card on Edit product is a list of settings rows (`pack-card.tsx`): each shows its value and opens in place, one at a time, through `<details name>`. The Stock page has Remove, Add and a menu on each row, and on phones each pack is a card with its three counts side by side.

- **Adding and removing stock:** `stock-change-dialog.tsx`, a popup on PC and a sheet from the bottom on phones, opened from the page's address (`?pack=<id>&mode=add|remove`, so one dialog serves a whole page; `?stock=` is the Stock page's own filter). It has quantity buttons, "All N" for what isn't held, reason chips and a live "30 → 25" line. It sends the same `delta` and `reason` to `adjustStock`. The older `?adjust=` address still opens it.
- **Who can change stock at once:** owners always. Staff can add below the approval limit at once. Anything staff remove waits for an owner however small, and so does a lower count on the stock sheet. Taking stock below what open orders hold is refused straight away.
- **Deleting a pack or product** (`requestDelete` in `governance/service.ts`, `delete-row.tsx`): an owner's happens at once after a confirm; staff give a reason and it waits on Approvals as a `delete-pack` or `delete-product` request. Both are refused while open orders hold its stock, when asked and again at approval.
- **What a delete does** (`applyDelete`): nothing is erased, because past orders, bills, quotations, stock history and sales reports look packs up by id. It sets `deletedAt` and hides the record (`active: false`, product `status: "draft"`), so the shop, baskets and checkout need no new code. It writes the remaining stock off through `applyStock`, and sets `alertBelow: 0` so the empty record stops counting as sold out. It renames the SKU or web address to `…-deleted-<last 6 of id>` so they can be used again (`shownSku()` shows the old SKU in history). Requests still waiting for it are withdrawn; one approved for later fails with a reason when its time comes.
- **Staff lists and saves** spread `notDeleted` (`src/lib/catalog/deleted.ts`) into their filters. A new staff list of packs or products must do the same.
- **Not built:** an Undo or Restore page. A deleted record stays in the database, so it can be restored by hand.

## Bug bash (12 November 2026)

Three read-only code reviews (shopper side; staff, owner and rider side; schools, policies, site shell, analytics and push), then the full test suites and the layout crawl. What was fixed:

- **Kept out of Google Analytics:** bill links (`/b/<code>` added to `SECRET_AFTER` in `analytics-url.ts`); the WhatsApp invites for shared baskets and families, which carry a secret link, are buttons (`whatsapp-button.tsx`) so the stream's outbound-click count never sees the code; a support conversation's title is sent as "Conversation" (`data-analytics-label`).
- **Push after signing out:** a browser where nobody is signed in turns its notifications off (`ServiceWorker signedOut`), so a shared phone stops showing the last person's orders and chats.
- **Home page offers:** a private code (not listed) or one used up is never shown (`advertisable`), and the wording includes the cap ("10% off, up to ₹50").
- **One-tap Buy** (kit, board, shared basket): tops the basket up to the list (`addLinesToBasket(…, { atLeast })`) instead of adding again; the kit's price counts only what's in stock.
- **Catalogue addresses:** a repeated key, a rating that isn't one or a value too long falls back instead of failing the page; an impossible product address finds nothing.
- **Same-day promise:** "Delivery today" and the countdown skip holidays and closed dates, naming the next open day (`deliveryPromise` in `commerce/delivery.ts`).
- **Basket:** the delivery line uses the shopper's own area fee (`deliveryArea`), not a fixed ₹30; the cash-on-delivery warning at checkout compares the total after the offer, as the server does.
- **Account:** a delivered order is no longer the "active order"; the bill buttons there get what they need for providers' bills; Saved counts only products still in the shop, and a hidden one can be taken out.
- **Bills:** a cancelled order has none, by any route; a bill once issued keeps each line's MRP, HSN, GST rate and Marathi name (`items.billed`, `factsOf`), so a later product edit can't rewrite it.
- **Staff:** Analytics no longer fails on a delivered order with no rider, and "on time" uses the delivered time from the timeline; a rider given another role from the picker hands back waiting deliveries; "Packs sold out" leaves out deleted packs; Stock → Recent changes shows sales as minus; the rider's delivered list no longer links to pages riders can't open.
- **Schools and policies:** sign-in returns to the school page someone came from; `/school/view` and `/school/use` encode `then`; `/school/catalog` takes a repeated key; a malformed `#…` on a policy page no longer shows the error page.
- **Profile:** saving a name no longer resets the payment method chosen before.
- **Product page:** "Create & add" (a new basket) links to that basket, not the shopper's own.

**Reported, not fixed:** a refund can be paid twice when Razorpay times out (payments are left to the owner); providers' own bills after short packing (the feature is switched off behind its checklist); hidden items in shared baskets still counted; the 320px header overlap at 200% text on back-arrow pages.

## Bill PDFs: errors and blank pages (13 November 2026)

Reported from the Android app: downloading a bill's PDF gave an error, and downloading or going back showed blank pages. The live server's logs can't be read from here, so the fixes cover every way this could happen. Look for `bill-pdf.failed`, `bill-pdf.retry` and `bill-pdf.slow-assets` in Vercel's logs to see which one it was.

- **The cause on the live site (found 13 November):** Vercel never received the serverless Chromium. `next.config.ts` named the route `/api/invoices/[id]/pdf` in `outputFileTracingIncludes`, and in the route glob `[id]` means one letter, i or d. So the Turbopack build matched no route, the PDF function went out without `@sparticuz/chromium/bin`, and every PDF failed. The key is now `/api/invoices/*/pdf`. A build shows the four archives in `.next/server/app/api/invoices/[id]/pdf/route.js.nft.json`, and `tests/next-config.test.ts` refuses a bracketed key.

- **Making the PDF** (`documents/pdf.ts`):
  - **Fonts and logo:** the page no longer waits for every font and the logo to load. It gives them 8 seconds (fonts 3 more), then prints without the slow one, instead of failing the whole PDF.
  - **A crashed Chromium:** a Chromium that died or hung since the last bill is thrown away. The bill is tried once more with a fresh one.
  - **On Vercel:** the serverless Chromium starts without its 3D graphics.
- **The buttons** (`components/bill-actions.tsx`, the bill page's bar in `documents/bill-bar.ts`, the view-only link `/b/<code>`):
  - **Errors in words:** a failed PDF shows the server's own reason ("Too many PDFs in a short time…", "The PDF couldn't be made just now…"). The host's timeout page becomes "The PDF took too long to make…", and a lost connection says so. The page stays as it was. Anything that isn't a PDF is never saved as one.
  - **Download never leaves the page:** on the view-only link and the bill page, Download PDF was a plain link to the PDF. It left a blank page behind in some phone browsers, or a page of bare error text when the PDF failed. It is now a button that saves the file in place.
  - **Saved files:** each file stays downloadable for 5 minutes, not 10 seconds, so Android's "Download again?" question can be answered.
  - **No blank WhatsApp window on a computer:** the window opened on the tap says "Making your PDF…", and WhatsApp *replaces* it. Back in that window used to land on an empty page. If the PDF fails, the window closes.
  - **Phone browsers that can't share files** (Firefox, some apps' own browsers): the PDF is saved, and an **Open WhatsApp** button opens the chat with the view-only link. A window opened by the page after the wait was blocked, so nothing happened before.
  - **Share is chosen by what the browser can do:** whether it can hand a PDF to another app, not just whether it's a touch screen. A share the phone refuses falls back to saving the file and Open WhatsApp.
  - **Print on a phone and in the app:** the bill opens in place, with **← Back** at the top, instead of in a separate window. The bill page shows Back whenever it was opened in place from the shop (View bill on the link, too).
  - **Several bills:** their PDFs are made one after another, not all at once on the server's one Chromium.
- **Tests:** `tests/e2e/bills.spec.ts` covers these:
  - the server's reasons;
  - the timeout page;
  - a non-PDF;
  - no window left behind;
  - the bar's errors;
  - the phone without file sharing;
  - Download staying on the link page;
  - View bill and Back;
  - the bill page's Download;
  - WhatsApp replacing the waiting window.

## English only (November 2026)

The owner asked on 2026-11-12 for the whole website in English. The English and मराठी switch is gone and nothing Marathi is shown; Marathi search still works.

- **One language:** `currentLocale()` (`src/lib/i18n.ts`) always answers `"en"`, so an old `ags_locale=mr` cookie is ignored. The switch (`locale-toggle.tsx`, `locale-action.ts`) is deleted from the top strip, footer, school header and staff menus. `?lang=mr` no longer switches a page, and links stop adding `?lang=`. `<html lang="en">`, and the Mukta font is no longer loaded.
- **Top strip:** the same dark strip without the switch. Phones show "Free from ₹500" on the left and the welcome code on the right.
- **Shop pages:** the Marathi line under home section headings, category tiles, the deal card and product titles is gone, and search suggestions show the brand instead of the Marathi name.
- **Staff forms:** Add and Edit product, Categories and Customize ask for English only. Specifications are "label | value". The database still keeps `mr` (the `localized` schema requires it): a new record gets the English words, and an edit keeps the Marathi already saved, because search matches it (typing वही still finds notebooks). "Other words shoppers type" still takes Marathi words.
- **Policies:** English only, version `2026-11-12.1`: the Marathi texts, the "English version prevails" line, the language cookie and "language" among account details are gone.
- **Unchanged on purpose:** bills (the Marathi and English and Shree styles, the shop's Marathi name, Noto Devanagari in PDFs), and Marathi search (aliases, `name.mr`, synonyms).
- **Left for a clean-up:** the dictionaries' Marathi halves (`copy`, `staffCopy`, `schoolCopy` and others, about 130 files) are never shown now, and can be deleted with the `Locale` type in a later change.

## What goes under a product page (November 2026)

The bottom of the shop's product page has up to three rows, chosen by `relatedFor` (`src/lib/catalog/related.ts`) with the rules in `related-rules.ts`. Only what's in stock shows, no item appears twice, and a row with nothing to show is left out, so a shop with few stock counts still looks short.

- **Often bought together:** a box (`bought-together.tsx`) with this item and up to 2 others, tick boxes and "Add all 3 · ₹75". An item counts only when at least 2 different customers (`MIN_CUSTOMERS`) ordered it with this one in the last 180 days, cancelled orders left out. Shoppers see only the items, never counts or names. If this item is sold out, the others show as a plain row.
- **Popular in this category:** stands in until sales can say what's bought together, ordered by real units sold, then the bestseller and featured marks. It takes at most half of a small category, and becomes "Popular in our shop" if the category has nothing else in stock. There's no "Add all", because these weren't really bought together.
- **Similar items:** the same category, same brand first, then closest in price.
- **Other items:** other categories, in `recommendationsFor`'s personal order, with a link to the catalogue.
- **Reads:** the orders and units sold are kept for a minute by `shared()`, and `{ "items.variantId": 1, createdAt: -1 }` is a new index on orders.
- **Screens:** rows use `MiniProduct` in `.mini-grid.related-row`: 5 across on a computer, swiping at tablet width and below. The school product page isn't changed.

## Providers' own bills, and Print or Share PDF on every bill (November 2026)

A provider can bill its items in its own name. The customer still places one order and pays once, but gets one bill per seller: Agarwal's (its own items and the delivery fee) and the provider's. Every bill, wherever it shows, has **Print bill** and **Share PDF on WhatsApp**.

- **Switching a provider on** (`/admin/providers`, Tax and billing; `src/lib/providers/billing.ts`, `billing-rules.ts`):
  - **Details:** a legal name, registration (Regular, Composition or Not registered), GSTIN (checked; it sets the state), address, a 1–3 letter bill prefix, a bill style ("Same as Agarwal's" by default) and the provider's written agreement.
  - **Who can change them:** an owner's changes apply at once. An admin's become a `provider-billing` request on Approvals, showing the old and new values (`submitProviderBilling` in `governance/service.ts`).
  - **The checklist:** the switch stays locked until the provider is live, registered, has a GSTIN in the shop's own state (IGST isn't supported) and the details and agreement are in. The owner also records once, for the whole shop, that the CA confirmed Agarwal's e-commerce (TCS) registration (`SystemSetting` `provider-billing`). Taking that back switches every provider off for new orders.
- **Splitting an order:**
  - **Who bills a line:** checkout records `billedBy` on each line of a provider that bills in its own name, so a later switch doesn't move a placed order's lines.
  - **Numbers:** at delivery, in the same step as Agarwal's bill, `issueProviderBills` (`commerce/provider-bills.ts`) numbers each provider's bill in its own series per financial year (`KT/26-27/0001`, `Sequence` key `provider-bill:<id>:<year>`, at most 16 characters). It saves the provider's details as they were on `order.providerBills`. If those details went missing since checkout, its lines go back on Agarwal's bill.
  - **Sharing the money** (`commerce/bill-split.ts`): the delivery fee is on Agarwal's bill, and a coupon is shared across the bills by value, to the paisa.
- **The provider's bill** (`documents/order-bills.ts`):
  - **What it carries:** the provider's name, address and GSTIN; its style; a signature box; and "Sold through Agarwal Online (… GSTIN …), which delivered it and collected the payment".
  - **Composition providers:** a "Bill of supply" with the composition line, and no tax.
  - **Agarwal's bill:** names the provider's bill it left out.
- **Print and Share** (`components/bill-actions.tsx`, `documents/bill-bar.ts`). **Where:** on the customer's order page (one row per bill), each delivered order in the history, each order in Family → Spent here (one pair per bill on another adult's order, whose page they can't open), the staff order page (with the kaccha bill), the packing slip and the bill page itself.
  - **Print** opens the bill and prints it.
  - **Share on a phone** (and the Android app) hands the PDF to the share list, where WhatsApp is. If making the PDF took longer than the browser lets a share wait, a second tap shares it.
  - **Share on a computer** saves the PDF and opens WhatsApp Web with the view-only link. From staff pages, it opens the customer's own chat.
  - **Never printed:** the buttons don't appear on paper or in the PDF.
- **The PDF** (`/api/invoices/[id]/pdf`, `documents/pdf.ts`):
  - **How it's made:** the same bill page, printed by Chromium on the server. That's `playwright-core` with `@sparticuz/chromium` on Vercel, and Playwright's own Chromium (or `PDF_CHROME_PATH`) elsewhere.
  - **Fonts:** Noto, including Devanagari, from Google Fonts.
  - **Speed:** one Chromium is shared and closes after a minute idle, so a PDF takes about 1 second (3 seconds cold).
  - **Limits:** 40 PDFs an hour per person.
  - **Check on a Vercel preview:** the function's size and memory.
- **View-only link** `/b/<code>`:
  - **What it shows:** the order's bills to view or download, without signing in (noindex). The code is a 24-character secret on `order.billShareToken`, made by `POST /api/invoices/[id]/link` the first time a bill is shared.
  - **Turning it off:** staff can make a new code (`?reset=1`), which turns the old one off (audited).
  - **Elsewhere:** `/api/invoices/[id]` and `/pdf` accept `?code=` in place of a sign-in.
- **For the CA:** the monthly "Provider bills" export (`commerce/provider-bills-report.ts`, `?month=YYYY-MM`). It has a sheet by provider and one by bill: taxable value and CGST/SGST from the inclusive prices, with zero for composition bills.
- **Not built:**
  - a settlements page per provider;
  - credit notes for returns of a provider's items (refunds work as before);
  - bills on the rider's pages (riders can't open bills yet);
  - Agarwal's own business details proposed by admins (they stay owner-only).
- **Before real use:** have the CA check one finished provider bill and the TCS position.

## Talk to the store on a phone (November 2026)

A customer's conversation (`/account/support/[id]`) is the whole screen on a phone, like a messaging app (`ChatPanel` with `screen`, `src/components/chat-panel.tsx`).

- **The bar:** Back to the conversation list, the title (cut with "…"), and the status, with "Reconnecting…" only when the connection drops. It also has a search button that opens a row under the bar.
- **While it's open:** the shop's header, tabs, basket bar, assistant and footer are hidden (`html:has(.chat-panel.is-screen)`), and only the messages scroll.
- **The keyboard:** the screen follows `visualViewport` (`--chat-vh` and `--chat-top`), so the typing box sits above the keyboard. On Android, Chrome otherwise keeps the page's height and hides the box under the keyboard.
- **Everywhere, including the staff page and computers:**
  - Day labels ("Today", "Yesterday", "13 Nov").
  - The typing box grows to about five lines.
  - Your messages are in the shop's brand colours.
  - A short chat sits at the bottom.
  - The connection pill and the search button wrap instead of running off a narrow screen, which was the original Android bug.
  - A closed chat shows Reopen above the typing box.
- **Tests:** `tests/e2e/support-chat.spec.ts` (a 360px phone and a computer). `store.spec.ts` waits for Send rather than the "Connected" pill, which a phone no longer shows.

## Delivery PIN codes (November 2026)

The address form no longer asks for a service area. It says "Delivering in …" and offers the PIN code as a dropdown (`src/components/address-pin-field.tsx`), on the Addresses page (add and edit) and in the checkout pop-up.

- **Area from the PIN:** `addressAction` finds the switched-on area that holds the PIN and saves its `areaId`. Each PIN belongs to one area. Checkout, fees, slots and orders are unchanged.
- **Who keeps the list:** the owner and admins (`area:pins`) on `/admin/pin-codes`: add a PIN to a switched-on area, or remove one after a confirmation. Both are in the audit trail (`service-area.pin-add`, `service-area.pin-remove`). The owner's Settings → Service areas still sets each area's fee and cash rules.
- **A removed PIN:** saved addresses that use it are kept, but checkout doesn't offer them; their edit form asks for a new PIN.
- **On the live site:** after deploying, add 402106 and 402125 on `/admin/pin-codes` (with Nagothane switched on).
- **Tests:** `tests/e2e/pin-codes.spec.ts`.

## No delivery time slots (29 November 2026)

Shoppers no longer choose a delivery time: the delivery partner comes as soon as possible. The owner chose a banner at checkout (sample A), a "today or next open day" promise, and removing the slot settings.

- **Checkout** (`components/expected-delivery.tsx`): where the time buttons were, "Expected delivery: today. We'll bring it as soon as possible." After the cutoff or on a closed day it names the next open day (`deliveryPromise`), and a page left open moves on at the cutoff. With no open day at all, the page says delivery is closed and the order button is off.
- **Order data:** checkout saves `deliveryDate` (`earliestDelivery`) and `deliveryWindow` = "As soon as possible" (`ASAP_WINDOW`). There's no capacity limit any more. `Order.slotId` stays optional for older orders, which keep showing their time; the `deliveryslots` and `slotpatterns` collections are left in the database, unused.
- **After ordering:** the order page says "Expected today, as soon as possible" and "On its way to you now". Riders' stops run by day, then the parcel on the way, missed ones, and the oldest order first.
- **Staff:** Settings has no delivery times or upcoming slots (delivery rules stay), and the "nothing to book" warnings are gone. Old audit entries keep their names.
- **Policies:** Shipping & Delivery, Terms and Privacy updated (`POLICY_VERSION` 2026-11-29.1), with the home FAQ.

## Incognito orders (December 2026)

For a phone or account other people use. A tick box at checkout, "Incognito order", the way Swiggy's Incognito Mode works (research: Swiggy hides the order from history 3 hours after delivery; Blinkit deletes history outright with no recovery; Amazon archives, still findable; Flipkart, Zepto, DoorDash and Uber Eats have nothing official).

- **Rule** (`lib/commerce/incognito.ts`): the order is placed, packed, tracked and billed like any other and stays open to the shopper while it is on its way. `PRIVATE_ORDER_HOURS` (3) after it ends (delivered, brought back, cancelled) it leaves everything the shopper sees. Hidden is not deleted: bills and tax records must be kept, so staff still see it.
- **Data:** `Order.incognito` and `Order.hiddenAt`. One `pre("save")` hook on the order schema sets `hiddenAt` the first time a private order has ended, whichever way it ended (every ending saves the document). `shopperSees()` is spread into every query that shows shoppers their own orders (orders list and page, account page, support's order picker, assistant, reorder, the buyer's invoice); `notPrivate` keeps private orders out of Buy again, the basket's reminders and suggestions; the "How did we do?" prompt skips them.
- **Family:** an incognito order never carries `familyId`, so it is out of Family spend as well.
- **Messages:** `notify()` looks at the `/account/orders/<id>` link; for an incognito order the title and text are neutral ("There is an update on your order."), the row is `quiet` (pushed to the phone, never listed or counted in the bell) and lives a day.
- **Shopper:** a note on the order page says what it does and when it leaves the history. **Staff and riders:** an "Incognito order" note on the order page, "· Incognito" in the order list, and "plain bag, don't read the items out" on the rider's stop.
- **Not covered:** the SMS the shop's delivery code sends, a push already on a lock screen, the browser's own history, the delivery partner seeing the items. Not changed: the policies (the shop keeps the record as before).
- Tests: `tests/incognito-order.integration.test.ts`, `tests/e2e/incognito.spec.ts`.
