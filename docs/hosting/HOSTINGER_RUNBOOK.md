# Running the shop on its own server (Hostinger KVM 4 + Coolify)

Status, 14 December 2026: the code is ready on the `hostinger` branch and nothing is deployed. The live shop
stays on Vercel + MongoDB Atlas + Cloudinary until the cutover (section 6), and Vercel stays paid for about a
month after it as the way back.

Server: Hostinger KVM 4 (4 vCPU, 16 GB, 200 GB), Mumbai, `191.215.50.86`, Ubuntu 24.04, Coolify at
`https://panel.agarwalonline.in`. Sign-in is by SSH key only (`~/.ssh/agarwal_vps` on the owner's Mac). The
Hostinger firewall lets in only 22, 80 and 443.

## 1. What the branch changes

| What | Where | Why |
|---|---|---|
| Docker image: Node 22, Next's standalone server, Chromium for bill PDFs, health check | `Dockerfile`, `.dockerignore` | Coolify builds and runs this |
| `GET /api/health`: 200 when the database answers, 503 when not | `src/app/api/health/route.ts` | Coolify switches to a new deploy only once it is healthy |
| The root layout waits for a visit (`connection()`) before reading the database: every page was drawn per visit already, and now a build needs neither the database nor the settings | `src/app/layout.tsx` | The image is built without secrets or a database |
| Standalone output only inside the Docker build; the commit is the deployment id | `next.config.ts` (`NEXT_OUTPUT`), `Dockerfile` (`NEXT_DEPLOYMENT_ID`) | A page left open across a deploy reloads instead of failing |
| Database: 20 connections, one kept warm, indexes built once per deploy | `src/lib/db/connect.ts` | One long-running server, not Vercel's sleeping copies |
| Photos kept on the server in four widths (320/640/1280/1600 WebP), served from `/media/<name>` with a one-year cache | `src/lib/evidence/disk.ts`, `src/app/media/[name]/route.ts` | No Cloudinary allowance to run out; no database read per photo |
| Private photos (complaints, packing, deliveries) stay behind `/api/evidence/<id>` and its sign-in check | unchanged route | |
| One-time move of every Cloudinary photo onto the server | `scripts/migrate-photos-to-disk.mjs` | |
| Scheduled jobs run by Coolify instead of Vercel Cron | `scripts/cron.mjs` | |
| Privacy policy: Hostinger hosts the site, database and photos; Cloudflare keeps the backups. Version `2026-12-14.1`, so shoppers tick the box once more at checkout | `src/lib/legal/privacy.ts`, `version.ts` | Only say what is true |

Checked and left alone:

- **Visitors' addresses** (sign-in and search limits read the first `X-Forwarded-For`). Tested on the server on
  14 December: Coolify's proxy replaces whatever a visitor sends with their real address. When Cloudflare's
  proxy goes in front later, Traefik must be told to trust Cloudflare's address ranges, or every visitor shows up
  as a Cloudflare address. That is a proxy setting, not code.
- **`waitUntil`** from `@vercel/functions` does nothing off Vercel. The server process stays alive anyway, so the
  background work still finishes.
- **Vercel's files** (`vercel.json`, `@sparticuz/chromium`) stay, so `main` still deploys to Vercel until cutover.
- **Atlas Search**: leave `ATLAS_SEARCH_ENABLED` unset. The built-in search answers, as it already does in the
  browser.

Merge `hostinger` into `dev` only at the cutover, because its privacy policy describes the new setup.

## 2. MongoDB on the server: it must be a replica set

Checkout, approvals, family accounts and the basket use MongoDB transactions. Transactions only work on a replica
set (Atlas is one), so a plain MongoDB container would break checkout. Run it as a one-member replica set: in
Coolify, use **+ New → Docker Compose Empty** with this file. Coolify fills `SERVICE_PASSWORD_*` itself.

```yaml
services:
  mongodb:
    image: mongo:8.0
    restart: unless-stopped
    environment:
      MONGO_INITDB_ROOT_USERNAME: root
      MONGO_INITDB_ROOT_PASSWORD: ${SERVICE_PASSWORD_MONGO}
      REPLICA_KEY: ${SERVICE_PASSWORD_64_MONGOKEY}
    # a replica set with passwords needs a key file; it's written from REPLICA_KEY at every start
    entrypoint:
      - bash
      - -c
      - |
        printf '%s' "$$REPLICA_KEY" > /data/replica.key && chmod 400 /data/replica.key && chown 999:999 /data/replica.key
        exec docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --keyFile /data/replica.key
    volumes:
      - mongo-data:/data/db
    # also starts the replica set the first time
    healthcheck:
      test: mongosh --quiet -u root -p "$$MONGO_INITDB_ROOT_PASSWORD" --eval "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] }).ok }"
      interval: 10s
      start_period: 30s
volumes:
  mongo-data:
```

- Turn on **Connect to Predefined Network** so the app can reach it. Do not publish a port: the database is never
  reachable from the internet.
- The app's `MONGODB_URI` is
  `mongodb://root:<password>@<mongodb container name>:27017/agarwal?authSource=admin&directConnection=true`.
  `directConnection=true` is needed because the replica set calls itself `localhost`.

## 3. The app in Coolify (staging first)

1. **+ New → Private Repository (with GitHub App)**: connect the GitHub repository (the one Vercel deploys from),
   branch `hostinger`. Build pack **Dockerfile**, port **3000**.
2. **Domain**: `https://staging.agarwalonline.in` (later `https://agarwalonline.in` and
   `https://www.agarwalonline.in`, with "redirect to non-www").
3. **Persistent storage**: a volume mounted at `/app/.local/uploads` (photos). Without it every deploy loses them.
4. **Health check**: path `/api/health`, port 3000 (the Dockerfile has the same).
5. **Advanced**: turn on *Include Source Commit in Build* (it becomes the deployment id).
6. **Environment variables**: below. Mark `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` as available at build time.

### Environment variables (names only; values come from Vercel → Settings → Environment Variables)

| Variable | Production | Staging |
|---|---|---|
| `MONGODB_URI` | the server's MongoDB (section 2), database `agarwal` | same server, database `agarwal_staging` |
| `APP_ORIGIN` | `https://agarwalonline.in` | `https://staging.agarwalonline.in` |
| `AUTH_SECRET`, `BETTER_AUTH_SECRET` (and `BETTER_AUTH_SECRETS` if set) | **same as Vercel**, or everyone is signed out | fresh ones |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | same as Vercel (build time) | a fresh one: `openssl rand -base64 32` |
| `CRON_SECRET` | same as Vercel, or a fresh one | fresh |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | **same as Vercel**, or phones' notification subscriptions stop working | leave out |
| `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | same as Vercel | leave out (no emails from a copy of real data) |
| `MINIMOTH_HOOK_URL`, `MINIMOTH_HOOK_TOKEN` | same as Vercel | same (sign-in codes go only to the phone that asks) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | same as Vercel | optional; needs the staging callback added in Google Cloud |
| `GA_MEASUREMENT_ID` | same as Vercel | leave out |
| `MOCK_OTP` | `false` | `false` |
| `APP_REGION` | `mumbai` (labels the speed logs) | `mumbai` |
| `CLOUDINARY_*`, `ATLAS_SEARCH_ENABLED`, `SEED_DEMO`, `VERCEL_*` | leave out | leave out |
| `ONLINE_PAYMENTS`, `RAZORPAY_*` | only if they're on at Vercel | leave out |

### Scheduled tasks (production only; times are UTC, as on Vercel)

Coolify → the app → **Scheduled Tasks**, each running in the app's container:

| Command | Schedule | India time |
|---|---|---|
| `node scripts/cron.mjs stock-report` | `30 * * * *` | every hour at :00 (low-stock email at the owners' hour, back-in-stock, basket reminders) |
| `node scripts/cron.mjs expire-reservations` | `0 21 * * *` | 02:30 |
| `node scripts/cron.mjs retention` | `30 21 * * *` | 03:00 |
| `node scripts/cron.mjs publish-scheduled` | `30 0 * * *` | 06:00 |

Staging gets none: they send emails and notifications.

## 4. Backups (before the cutover, not after)

Atlas M0 has no backups today. On the server:

- **Database**: a dump every hour, copied to Cloudflare R2 and kept for 14 days, with one a day kept for 3 months.
  A root cron job on the server runs `mongodump --archive --gzip` inside the MongoDB container and sends the dump
  to R2 with `rclone`. R2 encrypts what it stores.
- **Photos**: the uploads volume copied to R2 every night (`rclone sync`).
- **A restore is tested once** on staging before cutover. A backup nobody has restored doesn't count.
- **Uptime**: an outside monitor (UptimeRobot or Better Stack, free) calls `https://agarwalonline.in/api/health`
  every minute and emails or phones the owner.

## 5. Staging rehearsal

1. DNS: `A staging → 191.215.50.86`.
2. Create the MongoDB (section 2) and the staging app (section 3).
3. Copy the live data into `agarwal_staging` (`mongodump` from Atlas, `mongorestore` on the server).
4. In the staging app's terminal: `node scripts/migrate-photos-to-disk.mjs`, read what it would do, then run it
   again with `--apply`.
5. Click through on a phone: home, categories, search, a product's photos, basket, sign-in, a test order
   (cancel it), the staff pages, a bill PDF, uploading a product photo, Settings.
6. Restore a backup into a scratch database and check it.

## 6. Cutover night (late, when nobody orders)

1. A day before: lower the TTL of `A @` and `CNAME www` to 300 seconds.
2. Deploy `main` with the hostinger changes to the production app in Coolify, add the scheduled tasks, and check
   `/api/health` (the domain still points at Vercel).
3. Note the time, `mongodump` from Atlas, `mongorestore` into `agarwal` on the server.
4. Run the photo move in the production app: `node scripts/migrate-photos-to-disk.mjs --apply`.
5. DNS: `A @ → 191.215.50.86`, and `www` → the same address (in place of Vercel's CNAME). Leave MX, SPF, DKIM and
   DMARC alone (email stays at Hostinger).
6. Look for anything written to Atlas after the time in step 3 (orders, sign-ups) and copy it over.
7. Remove Vercel's crons (or the `CRON_SECRET` there) so jobs don't run twice. Keep the Vercel project, Atlas and
   Cloudinary for a month.

**Way back**: point DNS back at Vercel. Anything written on the server since the cutover has to be copied back to
Atlas first, so decide within hours, not days.

After a month without trouble: cancel Vercel Pro, then delete Cloudinary and the Atlas cluster after a final
export.
