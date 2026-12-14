# Google Play: store listing and Data safety (draft)

Drafted 2026-12-09 from the live site, the privacy policy (`src/lib/legal/privacy.ts`) and the app's code. Nothing here is a claim the app doesn't already make. Where an answer is a judgement call, section 4 says so.

Things that would make parts of this wrong if they change: turning on online payments, adding another analytics or advertising service, adding a new delivery area, or changing the privacy policy. Update the listing and the Data safety form at the same time.

---

## 1. Main store listing

| Field | Value |
|---|---|
| App name (max 30) | `Agarwal Online` |
| Default language | English (India) |
| App or game | App |
| Category | Shopping |
| Contact email (shown publicly) | The email on the live Contact page, so the listing matches the site (checked 2026-12-12), or another address you read and are happy to show |
| Phone (optional, shown publicly) | The store phone from the Contact page |
| Website | `https://agarwalonline.in` |
| Privacy policy | `https://agarwalonline.in/p/privacy-policy` |

### Short description (max 80)

```text
Stationery, school supplies, toys and games from your Nagothane store.
```

### Full description (max 4000)

```text
Agarwal Online is your neighbourhood store in Nagothane, now in an app. Order stationery, school supplies, toys and games, books, gifts, party items, snacks and home essentials, and our own delivery partners bring them to your door.

WHAT YOU CAN DO
• Browse the whole shop by category, search as you type, and sort or filter the results
• Add items to your basket and order in a few taps
• Pay when your order arrives: we take cash on delivery
• Follow your order from the shop to your door, and get order updates if you turn notifications on
• Buy again from your past orders
• Save favourites to a wishlist and share a list with family or friends
• Chat with the store about an order, or report a missing or damaged item and ask for a return
• Read reviews, and review what you have bought

FOR FAMILIES AND SCHOOLS
• Make a family account so the adults in your family see its orders in one place
• Add your children's school and class to find the right school kit, and get told when it is ready
• Schools can set up an account to ask for quotations on bulk orders

DELIVERY
• We deliver to Nagothane and Reliance Township. Check your PIN code in the app before you order.
• Orders placed before 3 PM are expected the same day. Checkout always shows the day to expect yours.
• Delivery is free once your basket reaches the free-delivery amount. The charge is always shown before you confirm.
• You give the delivery partner a 6-digit code only when you have your order in your hands.

YOUR DATA
We do not sell your personal data and we do not show ads. You can delete your account yourself, any time: agarwalonline.in/delete-account

THE STORE
Agarwal General Store (Shriram Traders), AT Nagothane, Bazarpeth, Dist. Raigad, Maharashtra 402106
```

### What's new (release notes for 1.1.0)

```text
First release on Google Play. Order stationery, school supplies, toys and more, with delivery in Nagothane.
```

### Graphics Play will ask for

| Asset | Size and rules | File |
|---|---|---|
| App icon | 512 × 512 PNG, 32-bit, under 1 MB | `assets/app-icon-512.png`. It is the full-bleed square (`public/icons/maskable-512.png`); Play rounds the corners itself. Don't upload `store_icon.png`, whose corners are already transparent and would be rounded twice |
| Feature graphic | 1024 × 500 PNG or JPEG, no transparency | `assets/feature-graphic-1024x500.png` |
| Phone screenshots | 2 to 8, PNG or JPEG, 16:9 or 9:16, each side 320 to 3840 px, under 8 MB | `assets/screenshots/01-home.png` to `05-delivery-check.png`, all 1080 × 1920 (9:16), in this order: home, a shelf, a product, the basket, the delivery check |

The screenshots were taken from the live shop, as the installed app shows it (the "Get the app" card is hidden, as it is in the app), in the shop's current pink colours and with today's products and prices. Retake them if the owners change the theme. There is no order-tracking or family screenshot: those screens need a signed-in account with real data.

---

## 2. Data safety

Play's form asks about everything the app handles, including what the website inside the app collects. These answers follow the privacy policy line for line.

### Top-level questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data collected by your app encrypted in transit? | Yes (everything is served over HTTPS) |
| Do you provide a way for users to request that their data is deleted? | Yes. Deletion link: `https://agarwalonline.in/delete-account` (also in the app under Account → Privacy & your data) |
| Committed to follow the Play Families Policy? | No: the app is for adults (see section 3, target audience) |
| Independent security review? | No |

### Data types: collected

"Shared" is **No** for every row. Services that process data for the store (hosting, database, WhatsApp/SMS and email sending, photo storage, analytics) count as service providers under Play's definition, so they are not sharing. See section 4.

| Group | Data type | What it is in this app | Required or optional | Purposes to tick |
|---|---|---|---|---|
| Personal info | Name | Account name; recipient's name; staff and delivery partners' names | Required | App functionality, Account management |
| Personal info | Email address | Account email, school contact email, staff work email | Optional | Account management, App functionality |
| Personal info | Phone number | Mobile number for sign-in codes and the delivery code; recipient's number | Required | App functionality, Account management, Fraud prevention, security, and compliance |
| Personal info | Address | Delivery addresses: street, landmark, PIN code | Required | App functionality |
| Personal info | User IDs | Account ID, sign-in session | Required | App functionality, Account management, Fraud prevention, security, and compliance |
| Personal info | Other info | A child's first name, school and class (family accounts, optional); a school's GSTIN and contact person | Optional | App functionality |
| Financial info | Purchase history | Orders: items, prices, offer used, status | Required | App functionality, Account management, Personalization, Fraud prevention, security, and compliance |
| Location | Approximate location | The city Google Analytics works out from the connection | Required | Analytics |
| Messages | Other in-app messages | Support chats, complaint and return details, quotation replies | Optional | App functionality |
| Photos and videos | Photos | Photos a customer adds to a complaint or return | Optional | App functionality |
| App activity | App interactions | Pages opened and taps (Google Analytics); basket and wishlist | Required | Analytics, App functionality, Personalization |
| App activity | Other user-generated content | Product reviews, ratings, shared-list names and items | Optional | App functionality |
| App info and performance | Other app performance data | Slow-page events sent to Google Analytics | Required | Analytics |
| Device or other IDs | Device or other IDs | Google Analytics visitor ID; the notification address of a device that turned notifications on; IP address and browser details of sign-ins | Required | Analytics, App functionality, Fraud prevention, security, and compliance |

### Data types: not collected

Leave these unticked: Precise location, User payment info (cash on delivery only), Credit score, Other financial info, all Health and fitness types, Emails and SMS or MMS (the app never reads a user's mail or texts), Voice or sound recordings (the search microphone is handled by the browser; the shop receives only the words), Music files, Other audio, Files and docs, Calendar events, Contacts, In-app search history (recent searches stay on the phone), Installed apps, Other actions, Web browsing history, Crash logs, Diagnostics, race, religion, sexual orientation and the other sensitive personal info types.

### Security practices

| Question | Answer |
|---|---|
| Encrypted in transit | Yes |
| Users can request deletion | Yes, with the deletion link above |
| Delete without deleting the account | Optional question. Yes is true for addresses and children, which can be removed in the app |

---

## 3. Other "App content" forms

| Form | Answer |
|---|---|
| Privacy policy | `https://agarwalonline.in/p/privacy-policy` |
| Ads | No, the app contains no ads |
| App access | Some functionality is restricted. Use the instructions below |
| Content rating | Category **All Other App Types** (Play's current wording; its example list includes consumer stores. Not "Social or Communication"). No violence, sexual content, bad language, gambling or controlled substances. Users can see each other's reviews. It shares no location. Digital purchases: none (physical goods only). Expect an "Everyone" style rating, plus a note that users interact |
| Target audience | **18 and over.** The terms say shoppers must be 18, or use the shop with a parent. Choosing a child age group would bring in Play's Families rules, which don't fit |
| News app | No |
| Government app | No |
| Financial features | None (no loans, wallet or banking; payment is cash at the door) |
| Health | None |
| Advertising ID | The app does not use it |
| Account deletion | `https://agarwalonline.in/delete-account` |
| Permissions declared | Only `POST_NOTIFICATIONS` (order updates). No form needed |

### App access instructions (paste into Play Console)

```text
You can browse the shop without signing in. To place an order, sign in.

Test account (email and password):
  Email: playstore-review@agarwalonline.in
  Password: <the password the script printed; not stored in this repo>

Steps: open the app, tap You, then Sign in, choose the Email tab and enter the details above.
To check out, add any item to the basket and choose the saved delivery address (Nagothane, PIN 402106).
Payment is cash on delivery only, so no payment is taken in the app. You can stop before confirming. If you do place an order, it reaches the store like any order and the store will cancel it.
Account deletion is under You > Privacy & your data > Delete my account.
```

A reviewer can't receive a WhatsApp or SMS code, so the account is made ahead of time with `npm run reviewer:create` (`scripts/create-reviewer.ts`). It makes the shopper account `playstore-review@agarwalonline.in` with a saved Nagothane address (PIN 402106) and prints a random password once. It was first run on 2026-12-12. Running it again resets the account and prints a new password, which then has to be updated in Play Console (Policy and programs > App content > Sign in details). The address never receives mail, because orders send none. The password is not kept anywhere in the repo.

---

## 4. Judgement calls worth a second look

1. **"Shared: No" for delivery partners.** They are the store's own delivery partners and see only what they need for a delivery. If any of them are independent contractors rather than your own staff, Play might read that as sharing for App functionality. Say so and I'll mark Name, Phone number and Address as shared.
2. **Google Analytics counts as a service provider only if Google can't use the data for itself.** In GA4: Admin → Data collection and modification → Data collection → Data sharing settings, switch off the options that let Google use the data (Google products and services, benchmarking, technical support, account specialists). Google signals and ad personalisation are already off in the code.
3. **"Required" versus "Optional".** I marked a type Required when the app can't take an order without it, and Optional when a shopper can skip it. Email is Optional because a shopper can sign up with a phone number. If you'd rather be conservative, marking more types Required is allowed. Marking something Optional that is actually forced is the risky direction.
4. **Staff and delivery partners use the same app.** Their name, phone, work email and work records are covered by the rows above, so no extra types are needed.
5. **If online payments are switched on later,** the payment provider handles card or UPI details. Update the form (User payment info), the privacy policy and `POLICY_VERSION` together.
6. **The developer name on the listing** comes from your Play developer account and should match the business that runs the shop (the Contact page names it as the legal business name).
