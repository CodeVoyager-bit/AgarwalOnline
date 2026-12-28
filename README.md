# Agarwal Online

Online store for Agarwal Online, a neighbourhood shop in Nagothane. Customers browse a bilingual English and Marathi catalog, order for home delivery, pay by cash on delivery or Razorpay, and chat with the store. Staff pack orders, run deliveries, manage stock and handle returns from the same app.

All seeded brands, products, people, addresses, orders and analytics are fictional. Seeded service areas start disabled, so the site never promises delivery coverage the store has not switched on.

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Testing](#testing)
- [Branches and workflow](#branches-and-workflow)
- [Deployment](#deployment)
- [Security](#security)
- [Known gaps](#known-gaps)
- [Troubleshooting](#troubleshooting)
- [More documentation](#more-documentation)

## Features

**Customers**

- Browse and search the catalog with live suggestions, in English or Marathi.
- Keep an anonymous basket for 30 days, merged into the account after sign-in.
- Sign up with a phone code and a password, then sign in with phone or email and the password (or Google). A code is sent only to create an account, to reset a forgotten password (which signs other devices out) and for the doorstep delivery check.
- Check out with cash on delivery or Razorpay. The server calculates the quote and applies the best valid promotion.
- Track, cancel and reorder orders, and download invoices.
- Save a wishlist, addresses and preferences.
- Save things to boards (Diwali gifts, school ideas), invite people to them, and buy a whole board in one tap.
- Keep more than one basket: fill a shared one (School list, Family monthly) with family or colleagues, and anyone on it can order it. Sharing is one link, sent on WhatsApp or copied, with one switch for whether it lets people edit.
- Review verified purchases, chat with support, raise complaints and request returns or refunds with photo evidence. A delivered order asks for a one-tap star rating, and the header bell counts unread updates.
- Shop as a family (`/account/family`): adults join with a one-time invite link, each order says who it was for, and the family sees what it spent here each month with invoices. Children are kept by school and class, so their school kit is one tap away once the store publishes it.

**Admins**

- Manage categories, products, variants, photos and stock, and school kits (a class list per school and year, copied from a board; publishing tells the parents of every matching child).
- Pack orders with substitutions, assign deliveries, reconcile cash on delivery and handle discrepancies.
- Moderate reviews, answer support chats with internal notes, and handle complaints and returns.
- View date-filtered operational analytics.

**Accountant** (`tally.<domain>`, locally `http://tally.localhost:3000`)

- Makes the files that put the website's bills into TallyPrime, fills in item and ledger names, and sees what has to be typed by hand. Nothing else of the shop opens there.
- Made for a laptop. Everything else typed into Tally has a sheet of its own (`src/lib/tally/sheets.ts` says what a row means; `src/components/tally-grid.tsx` is the spreadsheet): bank statements (Excel or CSV, with ledgers suggested from before), purchase bills, counter sales, returns, and any kind the owner adds under Add a sheet. Each entry goes in one file; a file Tally refused can be taken back.
- Names in Tally brings over Tally's own ledgers and stock items, so a name it would refuse is caught first.
- An owner lets anyone in by mobile number under Staff & roles → Tally access, whatever their role (`src/lib/tally/access.ts`). Owners always can.

**Wholesale: the counter** (`/admin/wholesale`, a menu group of its own once an owner switches it on in Settings → Wholesale)

- Bill a shop at its own rates, or a walk-in, with cash, UPI, bank, udhaar or a mix. Bills print on A4, A5 or a roll and are numbered `W/26-27/00001`.
- Answer the shops' orders line by line (have it, only some, don't have it), then bill them. Staff never see stock counts, because there are none.
- Keep items and rates, shops and their khata, and invitations. Items are wholesale's own: nothing here touches the shop's products, stock, orders or sales (`src/lib/wholesale` is the only way to these records, and a test keeps it so).
- The "Counter" staff type opens only New bill, orders and the day's bills.
- Testing marks everything TEST, and one button clears it afterwards.

**Wholesale: the shops** (`wholesaler.<domain>`, locally `http://wholesaler.localhost:3000`)

- A shop registers with an invitation (for one mobile number, or a link that one person can use) or asks for an account; its number is checked once, by a code. The same login works on every address.
- It sees its own rates, sends a list (from the items, in words or as a photo), says OK to what we can send, and sees its bills and khata.

**Delivery partners**

- See only their assigned orders.
- Record attempts, failure reasons, photo evidence, delivery OTP confirmation and cash collected.

**Super admins**

- Give a customer a staff role, create new staff accounts, and revoke access.
- Approve requests, publish or pause promotions, and issue full or partial refunds.
- Configure service areas and delivery rules.
- Review the masked audit trail and check which providers are configured.

Every sensitive change is authorized on the server and written to the audit log.

## Tech stack

| Area | Technology |
|---|---|
| Framework | Next.js 16 App Router, React 19, TypeScript in strict mode |
| Database | MongoDB 7 or newer, run as a replica set, with Mongoose 9 |
| Authentication | better-auth 1.7 with the MongoDB adapter and the phone-number plugin |
| Validation | Zod 4 |
| Styling | Hand-written CSS in `src/app/globals.css`, with self-hosted fonts |
| Payments | Razorpay REST API |
| Image storage | Cloudinary signed uploads |
| Support chat | Polling an authenticated API route. No separate chat server. |
| Tests | Vitest for unit and integration tests, Playwright with axe-core for end-to-end and accessibility tests |

## Project structure

```
src/
  app/            Pages and API routes (App Router)
    api/          Auth, chat, uploads, evidence, invoices, payments, catalog suggestions, cron jobs
    account/      Customer account, orders, support chat, complaints
    admin/        Admin workspaces
    super-admin/  Staff, approvals, promotions, refunds, audit
    delivery/     Delivery partner screens
  components/     Shared UI
  lib/            Server-side domain logic, one folder per area
    auth/         better-auth config, sessions, permissions, rate limits
    chat/         Support chat service and models
    commerce/     Basket, checkout, orders
    db/           Connection and core models
    env.ts        Environment validation
scripts/          Seed script and scheduled jobs
tests/            Vitest tests; tests/e2e holds Playwright specs
docs/             Architecture, implementation notes, service costs, Atlas Search index
```

## Getting started

### Prerequisites

- **Node.js 20.19 or newer.** Node 22 is recommended, and `.nvmrc` pins it.
- **npm.**
- **MongoDB 7 or newer, running as a replica set.** Orders use transactions, which fail on a standalone MongoDB server. A free MongoDB Atlas cluster is already a replica set.

### 1. Install dependencies

```bash
npm ci
```

### 2. Set up a database

Choose one option.

**Option A: MongoDB Atlas.** This is the easiest option.

1. Create a free cluster at [cloud.mongodb.com](https://cloud.mongodb.com).
2. Under **Database & Network Access**, create a database user with read and write access. Use an autogenerated password, which avoids characters that break the connection string.
3. Under **IP Access List**, add your current IP. For Vercel, add `0.0.0.0/0`, because Vercel has no fixed IPs.
4. Click **Connect**, then **Drivers**, and copy the connection string.
5. Add the database name `agarwal` after `.net/`, just before the `?`. Without it, all data goes into a database called `test`.

**Option B: local MongoDB with Docker.**

```bash
docker run -d --name agarwal-mongo -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
```

Then initialise the replica set once:

```bash
docker exec agarwal-mongo mongosh --eval 'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "localhost:27017" }] })'
```

Your connection string is `mongodb://127.0.0.1:27017/agarwal?replicaSet=rs0`.

**Option C: local MongoDB installed with Homebrew.** Start it in its own terminal:

```bash
mongod --dbpath .local/mongo --port 27017 --replSet rs0 --bind_ip 127.0.0.1
```

Then initialise the replica set once:

```bash
mongosh --port 27017 --eval 'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'
```

Create the `.local/mongo` folder first. Git ignores it.

### 3. Create better-auth indexes

better-auth doesn't create indexes on MongoDB. Without them, every signed-in request scans the sessions collection. Run this once against your database, replacing the connection string:

```bash
mongosh "YOUR_MONGODB_URI" --eval 'db.authSessions.createIndex({ token: 1 }, { unique: true }); db.authSessions.createIndex({ userId: 1 }); db.authAccounts.createIndex({ userId: 1 }); db.authAccounts.createIndex({ providerId: 1, accountId: 1 }); db.authVerifications.createIndex({ identifier: 1 }); db.authRateLimits.createIndex({ key: 1 })'
```

The app creates its own indexes the first time it starts.

### 4. Configure the environment

```bash
cp .env.example .env
```

Fill in `MONGODB_URI`, then generate the secrets. Run this once for `AUTH_SECRET` and again for `BETTER_AUTH_SECRET`:

```bash
openssl rand -hex 32
```

Run this for `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`:

```bash
openssl rand -base64 32
```

Every variable is described in [Environment variables](#environment-variables).

### 5. Create the owner account

```bash
npm run owner:create
```

It asks for a name, email, mobile number and password. The password is typed hidden and never printed. The account becomes a super admin who signs in at `/login` like everyone else, lands on the store overview, keeps the owner pages (Store settings, Staff & roles, Approvals, Offers, Refunds, Audit trail) in the same workspace menu, and gives other people staff roles from Staff & roles. Running it again for the same email resets that password and signs out its old sessions.

### 6. Load demo data (optional)

```bash
npm run seed
```

The seed loads a fictional stationery and gift catalog (11 aisles, 41 products), two offers and the service areas (switched off). It only runs when `SEED_DEMO=true`, and never in production. It is safe to run again, because it keeps existing stock.

For a local or test database, `npm run seed -- --demo-accounts` also adds a demo customer, fictional staff and eight demo orders:

| Role | Sign in at | Demo account |
|---|---|---|
| Customer | `/login` | Phone `9000000001`, with the code in `MOCK_OTP_CODE` |

Never pass `--demo-accounts` against a deployed database: the demo staff have no password, but with mock OTP switched on anyone could sign in as them by phone. Every real staff login is the owner from `npm run owner:create`, or people the owner gives a staff role on the Super Admin page.

### 7. Run the app

```bash
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). `APP_ORIGIN` must match the address in your browser exactly. The app also accepts `localhost` for `127.0.0.1` during local development.

**On a phone on the same Wi-Fi:** `npm run phone` serves a production build at `https://<this PC's Wi-Fi address>:3443`, and prints the exact address. Production compiles every page up front and minifies the scripts, so pages open quickly on a phone; the dev server compiles each page on first visit. The certificate is made on this PC (in `.local/phone-cert`), so the first visit shows "Your connection is not private": tap **Advanced**, then **Proceed**. The build is redone only when the code changed (`npm run phone -- --build` forces it). Production mode refuses `MOCK_OTP=true` unless `.env` also has `ALLOW_MOCK_OTP_IN_PRODUCTION=true`. If the phone can't open the address, the router may keep Wi-Fi devices apart: connect the PC to the phone's hotspot and run it again.

## Environment variables

The app validates these on startup and refuses to run with an invalid combination. `.env.example` is the template.

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | Connection string for a replica set. The database name comes from the path. |
| `APP_ORIGIN` | Yes | Public origin, such as `https://agarwal-online.vercel.app`. A trailing slash or path is ignored. Must use `https://` in production. |
| `AUTH_SECRET` | Yes | 32 or more random characters. Also hashes delivery handover codes, so don't rotate it casually. |
| `BETTER_AUTH_SECRET` | Production | 32 or more random characters. It signs session cookies. It falls back to `AUTH_SECRET` when blank. |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | With more than one server | Base64 AES key, 16, 24 or 32 bytes. It must be identical on every instance and at build time. |
| `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | For email confirmation and quotations | Set all three. `SMTP_USER` is the Hostinger mailbox (`orders@yourdomain.in`), `SMTP_PASS` its password, and `EMAIL_FROM` looks like `Agarwal Online <orders@yourdomain.in>` with the same address. Blank in development prints each email, with its link, in the dev-server log. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For Google sign-in | Set both, or leave both blank to hide the Google buttons. |
| `MOCK_OTP` | No | `true` accepts `MOCK_OTP_CODE` instead of sending SMS. Forbidden in production. |
| `MOCK_OTP_CODE` | No | Six-digit code used when mock OTP is on. Defaults to `246810`. |
| `ALLOW_MOCK_OTP_IN_PRODUCTION` | Pre-launch testing only | `true` lets mock OTP run on a Vercel test deployment, which always runs in production mode. Any `MOCK_OTP_CODE` is accepted, and anyone who knows it can sign in as any phone number. Remove it before real customers use the site. |
| `MINIMOTH_HOOK_URL`, `MINIMOTH_HOOK_TOKEN` | Production | MiniMoth sends the login and delivery codes. Set both or neither. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | For online payment | Set all three, or checkout offers cash on delivery only. Production requires `rzp_live_` keys. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Production | Set all three or none. Without them, photos are saved to `.local/uploads` on the server's disk. |
| `ATLAS_SEARCH_ENABLED` | No | `true` switches product search to Atlas Search. Enable it only after creating the index. |
| `CRON_SECRET` | On Vercel | 16 or more characters. Vercel Cron sends it to the job routes, which refuse every call without it. |
| `EVIDENCE_RETENTION_DAYS` | No | Days to keep complaint, packing and delivery photos. Defaults to 90. Product photos are never deleted. |
| `AUDIT_RETENTION_DAYS` | No | Days to keep audit entries. Defaults to 730. |
| `SEED_DEMO` | Seeding only | Needed by `npm run seed`. The seed refuses to run in production. |

Tests use `TEST_MONGODB_URI`, passed on the command line. Vitest does not read `.env`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server on `127.0.0.1:3000`. |
| `npm run dev:warm` | The development server, plus a first visit to the main pages so they are compiled before anyone clicks. |
| `npm run dev:lan` | The development server, open to phones on the same Wi-Fi over `http`. |
| `npm run phone` | A production build for a phone on the same Wi-Fi, over `https` on port 3443. Fast on the phone; rebuilds only when the code changed. |
| `npm run build` | Creates a production build. |
| `npm start` | Serves the production build. |
| `npm run lint` | Runs ESLint. |
| `npm run typecheck` | Runs the TypeScript compiler without emitting files. |
| `npm test` | Runs Vitest. Integration tests need `TEST_MONGODB_URI`. |
| `npm run test:e2e` | Runs Playwright on desktop Chromium and a Pixel 7 profile. |
| `npm run owner:create` | Creates or resets the owner account, prompting for the password. |
| `npm run seed` | Loads fictional demo data. |
| `npm run migrate:phone-index` | One-time upgrade for databases created before 27 September 2026, so accounts made with Google can exist without a phone number. |
| `npm run migrate:product-photos` | One-time upgrade for databases with product photos uploaded before 29 September 2026, which were wrongly given an expiry date and would have been deleted by the retention job. |
| `npm run migrate:roles` | One-time upgrade for databases created before 24 September 2026, which stored a single `role` per user. |
| `npm run reservations:expire` | Releases stock held by abandoned checkouts. |
| `npm run approvals:publish` | Publishes approved changes whose scheduled time has passed. |
| `npm run retention:run` | Deletes expired notifications, evidence photos and old audit entries. |

The seed and job scripts load `.env` from the project folder. Node stops with a "not found" error if that file is missing.

## Testing

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
TEST_MONGODB_URI='mongodb://127.0.0.1:27017/ags_test_local?replicaSet=rs0' npm test
```

```bash
npm run test:e2e
```

- **Integration tests skip silently without `TEST_MONGODB_URI`.** Without it, the run looks green but hasn't tested the database code.
- **Tests only touch disposable databases.** The database name must start with `ags_test`, and each test run deletes it afterwards.
- **Playwright starts its own app** on port 3002, with the `ags_test_e2e` database on the local MongoDB at port 27028. Change the URI in `playwright.config.ts` if your MongoDB runs elsewhere.
- **Accessibility checks.** axe-core checks cover WCAG A and AA rules automatically. They don't replace testing on real devices, with a keyboard and with a screen reader.

GitHub Actions runs lint, the typecheck, and unit and integration tests against a temporary MongoDB replica set on every push to `main` or `dev` and on every pull request. See `.github/workflows/ci.yml`.

## Branches and workflow

| Branch | Purpose | Deploys to |
|---|---|---|
| `main` | Production. Only changes through a reviewed pull request from `dev`. | The live site: Coolify on the shop's own server builds every push |
| `dev` | Day-to-day work. Feature branches start here and merge back here. | Nothing |
| `vercel` | The code as it last ran on Vercel (15 December 2026), kept as the way back. | Nothing while the Vercel project is paused |

1. Start from `dev`. For anything bigger than a small fix, create a feature branch from it.

```bash
git switch dev
```

```bash
git switch -c feature/short-description
```

2. Push the branch and open a pull request into `dev`. CI must pass before merging.
3. When `dev` is ready to release, open a pull request from `dev` into `main`. Merging it deploys the live site.

**Protect `main` on GitHub.** Under **Settings**, then **Branches**, add a rule for `main`. Require a pull request before merging, require the CI `verify` check to pass, and block force pushes.

**Keep `dev` away from live data.** In Vercel, set `main` as the production branch under **Settings**, then **Git**. Give the Preview environment its own `MONGODB_URI`, pointing at a separate database such as `agarwal_dev`, plus its own secrets. Otherwise, testing a `dev` preview would read and change real orders.

## Deployment

### Vercel

1. Import the GitHub repository in Vercel.
2. In **Settings**, then **General**, set Node.js to 22.x.
3. Add every production variable under **Settings**, then **Environment Variables**. Use fresh secrets that aren't used anywhere else, `APP_ORIGIN` set to your HTTPS domain, and `MOCK_OTP=false`. Leave out `SEED_DEMO`.
4. Add `CRON_SECRET` to the Production environment, so the scheduled jobs can run. A production build runs `scripts/check-env.ts` first and fails with a list of missing or invalid variables, so a bad environment never reaches the live site.
5. In Atlas, allow `0.0.0.0/0` in the IP Access List.
6. Deploy, then add your domain.

`vercel.json` pins functions to the Mumbai region, `bom1`, next to the Atlas cluster in AWS `ap-south-1`. If your cluster is in another region, change it to the nearest Vercel region.

Vercel's free Hobby plan is for non-commercial use only, so a live store needs the Pro plan. Hobby also rejects any cron job that runs more than once a day, so `vercel.json` schedules every job daily.

Support chat polls an API route. It checks every 4 seconds while active, every 12 seconds when quiet, and pauses in hidden tabs. It needs no extra service and works on Vercel.

### Other hosts

Any host that runs a persistent Node.js server works, such as a VPS, Render or Railway:

```bash
npm ci && npm run build && npm start
```

Put HTTPS in front of it, and set the same environment variables.

The shop's own server (Hostinger, deployed by Coolify) builds the `Dockerfile` instead: photos stay on the
server's disk, scheduled jobs run from Coolify, and MongoDB runs beside it as a one-member replica set. See
[docs/hosting/HOSTINGER_RUNBOOK.md](docs/hosting/HOSTINGER_RUNBOOK.md).

### Third-party services

- **Hostinger mailbox (email confirmation and quotations).** The site sends from a Hostinger Business Email mailbox over SMTP (`smtp.hostinger.com`, port 465), so sent mail shows in that mailbox's Sent folder and replies land in its inbox. In hPanel → **Emails**, create the mailbox (for example `orders@yourdomain.in`) and set its password. While the domain's DNS is managed at Hostinger, its MX, SPF, DKIM and DMARC records are added for you; if the nameservers move elsewhere, copy those records across or mail will land in spam. Put the mailbox in `SMTP_USER`, its password in `SMTP_PASS` and the sender in `EMAIL_FROM`, both locally and in Vercel's Production variables. New accounts get a confirmation link after sign-up, and the account page has a **Send confirmation link** button. The link works for 24 hours and only confirms the address; it never signs anyone in. Once an email is confirmed, Google sign-in with that address opens the existing account directly.
- **Google sign-in.** In the Google Cloud Console, open **APIs & Services**, set up the **OAuth consent screen**, then under **Credentials** create an **OAuth client ID** of type **Web application**. Add one **Authorised redirect URI** per address the site runs on: `http://localhost:3000/api/auth/callback/google` for local work and `https://YOUR_DOMAIN/api/auth/callback/google` for each live address. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. The redirect address is built from `APP_ORIGIN`, so the two must match exactly. Google signs a person in to an existing account only when that account's email is verified. Anyone else sees a message asking them to sign in another way first and connect Google from the account page. People who join with Google have no mobile number on their account; delivery addresses still carry their own number.
- **Cloudinary.** Copy the cloud name, API key and API secret from **Settings**, then **API Keys**. There's nothing else to configure, because the server signs each upload.
- **Razorpay.** Add the key ID and secret from the dashboard. Create a webhook pointing at `https://YOUR_DOMAIN/api/payments/razorpay/webhook` with a secret of your choice. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `refund.processed` and `refund.failed`.
- **Login and delivery codes.** The app makes and checks every 6-digit code; [MiniMoth](https://minimoth.dev) only delivers it (`src/lib/auth/sms.ts`): WhatsApp first, then a text from MiniMoth's own DLT-registered sender, never a call, so the store needs no DLT registration. The cost is MiniMoth's name on the message instead of the shop's. Setup: sign up at app.minimoth.dev, create a project, enable its "Auth0 Hook" card (MiniMoth's plain delivery hook: a POST of `{phone, code}`), and copy the Live Hook URL and Token into `MINIMOTH_HOOK_URL` and `MINIMOTH_HOOK_TOKEN`. 2Factor was tried first (2026-10-10) and dropped: without the store's own DLT registration it read the codes out in phone calls.
- **Atlas Search (optional).** Create a search index named `products` on the `products` collection from [docs/atlas-search.json](docs/atlas-search.json), then set `ATLAS_SEARCH_ENABLED=true`. Synonyms are managed from the super-admin dashboard.

### Scheduled jobs

These must run in production:

| Job | Ideal frequency | Vercel schedule now | Route | On other hosts |
|---|---|---|---|---|
| Expire abandoned Razorpay checkouts and release their stock | Every minute | Daily, 02:30 IST | `/api/cron/expire-reservations` | `npm run reservations:expire` |
| Delete expired data | Daily | Daily, 03:00 IST | `/api/cron/retention` | `npm run retention:run` |
| Publish approved scheduled changes | Every minute | Daily, 06:00 IST | `/api/cron/publish-scheduled` | `npm run approvals:publish` |

On Vercel, `vercel.json` schedules these automatically on production deployments, using `CRON_SECRET`. Previews don't run crons. On the shop's own server, Coolify's Scheduled Tasks run `node scripts/cron.mjs <job>` (the runbook lists them). Hobby may run each job up to 59 minutes after its scheduled time.

The daily schedules keep the project deployable on the free Hobby plan. Daily is fine for retention. It's also fine for the other two while Razorpay is off and nobody schedules approvals. Once you switch to Pro and turn on Razorpay, change the first and third schedules to `* * * * *`. Otherwise stock held by an abandoned online payment stays reserved until the next daily run.

On other hosts, run the npm scripts from cron instead.

### Production checklist

- [ ] Fresh production secrets, with `MOCK_OTP=false` and `ALLOW_MOCK_OTP_IN_PRODUCTION` removed
- [ ] `APP_ORIGIN` set to the HTTPS domain
- [ ] Owner account created on the production database with `npm run owner:create`
- [ ] better-auth indexes created on the production database
- [ ] MiniMoth live hook set (`MINIMOTH_HOOK_URL`, `MINIMOTH_HOOK_TOKEN`), `MOCK_OTP=false`, `ALLOW_MOCK_OTP_IN_PRODUCTION` removed
- [ ] Razorpay live keys and webhook set up
- [ ] Cloudinary configured
- [ ] `CRON_SECRET` set, and the three jobs showing successful runs under **Settings**, then **Cron Jobs**, in Vercel
- [ ] Only verified service areas enabled
- [ ] A paid Atlas tier with backups, and a tested restore
- [ ] Monitoring and error alerts
- [ ] Tested on real phones, with the Razorpay sandbox

### Android app

The Android app is a Trusted Web Activity: a small APK, built by Google's [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap), that opens `https://agarwalonline.in` full-screen through Chrome. New features on the site show up in the app straight away; only a change to the app's name, icon, colours or package needs a new APK. It's offered as a direct download on `/app` (Get the app), not on the Play Store.

- `android/twa-manifest.json` describes the app (package `in.agarwalonline.app`, colours, icons from the live site); the rest of `android/` is generated from it.
- `public/.well-known/assetlinks.json` holds the signing key's SHA-256 fingerprint. While it matches, the app opens without a browser address bar.
- The built APK is served from `public/downloads/agarwal-online.apk`.
- The app (and the installed web app) opens `/app-start.html` first: a logo and grey shapes that the service worker keeps on the phone, so the app never opens on an empty (in dark mode black) screen while the first page downloads. It then opens the home page, or the page in `?to=` for the long-press shortcuts.

**The signing key is not in the repo.** It lives at `~/.android-keys/agarwal-online.keystore`, with its password in `~/.android-keys/agarwal-online-passwords.txt`. Back both up somewhere safe (a password manager). Android only installs an update signed with the same key, so without it everyone would have to uninstall the app and install a new one.

To ship a new APK (needs JDK 17 and the Android SDK; `~/.bubblewrap/config.json` points Bubblewrap at them):

1. In `android/twa-manifest.json`, raise `appVersionCode` by one and set `appVersionName`.
2. In `android/`, run `npx @bubblewrap/cli update --skipVersionUpgrade`, then `npx @bubblewrap/cli build --skipPwaValidation` (it asks for the keystore password, or reads `BUBBLEWRAP_KEYSTORE_PASSWORD` and `BUBBLEWRAP_KEY_PASSWORD`).
3. Copy `android/app-release-signed.apk` to `public/downloads/agarwal-online.apk`, update the size on `src/app/app/page.tsx` if it changed, and deploy.

**Google Play.** Play takes the bundle, not the APK: upload `android/app-release-bundle.aab` (the same build) in Play Console. With Play App Signing, Google re-signs the app with its own key, so `assetlinks.json` must list both fingerprints: this key's, and Play's from Play Console → App integrity. Every upload needs a higher `appVersionCode`. Play's account-deletion rule is met by `/delete-account` (`src/lib/profile/delete-account.ts`); its URL goes in the Data safety form.

## Security

- **Never commit secrets.** Git ignores `.env` and every other `.env.*` file except `.env.example`. Keep production values in your host's secret settings.
- **Sessions.** better-auth stores sessions in the database and sets signed, HTTP-only, SameSite=Lax cookies. Every session, staff included, lasts 30 days and renews itself once a day while in use. Deactivating a user or revoking their sessions takes effect on the next request.
- **One sign-in for everyone.** Every account holds the customer role. Staff hold one extra role, sign in on `/login` like any customer, and open their workspace from the top-right account menu. Staff pages have their own header, with a search that finds settings, actions and pages (Ctrl K) instead of products. Mock OTP therefore also opens staff workspaces, which is one more reason to remove it before launch.
- **Every protected page, action, API route and chat poll checks the session and permissions on the server.** Form posts and chat posts from other sites are rejected.
- **Rate limits.** Sign-in, OTP, chat and search endpoints are rate limited.
- **Minimum password length.** Customer and staff passwords need at least 8 characters.

## Known gaps

These still need work before a full launch:

- **Evidence photos are public.** Cloudinary stores them as public images, and the app only guards the link. Complaint and delivery photos should use private assets with short-lived signed links.
- **Deferred features.** GPS tracking, route optimisation, advanced reporting, loyalty points, subscriptions, custom roles and two-factor sign-in for super admins aren't built.

## Troubleshooting

| Problem | Fix |
|---|---|
| `MongoServerError: bad auth` | The database user's password doesn't match. Atlas can't show existing passwords, so reset it in **Database Users** and update `.env`. |
| Transaction errors on checkout | MongoDB isn't running as a replica set. Add `--replSet` and run `rs.initiate()`. |
| Data appears in a `test` database | The connection string has no database name. Add `/agarwal` before the `?`. |
| `node: .env: not found` from a script | The seed, owner and job scripts need a `.env` file in the project folder. |
| Sign-in fails with `APP_ORIGIN` errors | The browser address must match `APP_ORIGIN` exactly, including port and protocol. |
| Tests pass suspiciously fast | `TEST_MONGODB_URI` isn't set, so integration tests were skipped. |
| Changes to `.env` aren't picked up | Restart the dev server. The database connection is opened once and cached. |
| Sign-in works but every page says forbidden, or staff see no workspace | The database still has the old single `role` field. Run `npm run migrate:roles` once. |

## More documentation

- [Architecture](docs/ARCHITECTURE.md): boundaries, data model and retention policy
- [Implementation notes](docs/IMPLEMENTATION.md): decisions and how each area works
- [External services](docs/EXTERNAL-SERVICES.md): providers and their costs
- [Photo credits](docs/PHOTO-CREDITS.md): sources for catalog images, which are representative and don't show real packaging

This is a private project. It has no open-source license, so the code can't be reused without the owner's permission.
