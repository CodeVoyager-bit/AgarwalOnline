# Running the shop on its own server (Hostinger KVM 4 + Coolify)

Status, 14 December 2026: the code is ready on the `hostinger` branch and nothing is deployed. The live shop
stays on Vercel + MongoDB Atlas + Cloudinary until the cutover (section 8), and Vercel stays paid for about a
month after it as the way back.

Server: Hostinger KVM 4 (4 vCPU, 16 GB, 200 GB), Mumbai, `191.215.50.86`, Ubuntu 24.04, Coolify at
`https://panel.agarwalonline.in`. Sign-in is by SSH key only (`~/.ssh/agarwal_vps` on the owner's Mac). The
Hostinger firewall lets in only 22, 80 and 443.

The plan in one line: build **one** database and **one** app in Coolify, rehearse on
`staging.agarwalonline.in` with a copy of the live data, then on cutover night copy the data again and move the
same app to `agarwalonline.in`. Photos moved during the rehearsal stay on the server, so cutover night only fetches
the ones added since.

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
| Product videos: up to 3 per product, a minute and 60 MB each, shown after the photos (never the cover). Kept as uploaded on the uploads volume and streamed in byte ranges from `/media/<name>.mp4` (Safari needs ranges); the preview picture is a frame the staff member's browser takes. Refused, and the Videos panel hidden, while Cloudinary keys are set, so the Vercel site never stores one | `src/lib/catalog/videos.ts`, `src/app/api/uploads/video/route.ts`, `src/app/media/[name]/route.ts`, `src/components/product-videos.tsx` | Cloudinary's free plan would run out after a few hundred plays. Videos count towards the backup's free 10 GB on R2: at ~20 MB each, about 400 fit beside today's 244 MB of photos |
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

## 2. Before anything else (owner)

1. **Coolify account**: change the password, turn on two-factor sign-in, turn off auto-update (Settings), and
   rename "My first project" to "Agarwal Online".
2. **GitHub**: Coolify → **Sources → + Add → GitHub App**. Give it a name, set *Organization* to
   `Shriram-Traders` (the repository Vercel deploys from is `Shriram-Traders/AgarwalOnline`). Leave *System wide*
   off and **untick** *Pull request previews* (Vercel already builds those, and here they'd get the shop's real
   settings) and *GitHub Actions runners* (it would let workflows run code on the server). **Continue**, pick
   `https://panel.agarwalonline.in` as the webhook address (the server's own `:8000` address is shut by the
   firewall, so pushes would never deploy), press **Register Now**, and on GitHub install it on **only** the
   `AgarwalOnline` repository. This needs an owner of the Shriram-Traders organisation on GitHub.
3. **DNS** (the Hostinger account that holds agarwalonline.in): add `A staging → 191.215.50.86`. Touch nothing else.
4. **Vercel → Settings → Environment Variables** open in another tab: the values are copied from there (section 4).

## 3. The database (Coolify)

Checkout, approvals, family accounts and the basket use MongoDB transactions. Transactions only work on a replica
set (Atlas is one), so a plain MongoDB container would break checkout. This runs it as a one-member replica set.

1. Coolify → Agarwal Online → production → **+ New → Docker Compose** (under Applications, "Docker source"; older Coolify calls it *Docker Compose Empty*), paste this file, **Save**. Not the ready-made **MongoDB** under Databases: it isn't a replica set.

```yaml
services:
  mongodb:
    image: mongo:8.0
    restart: unless-stopped
    environment:
      MONGO_INITDB_ROOT_USERNAME: root
      MONGO_INITDB_ROOT_PASSWORD: ${SERVICE_PASSWORD_MONGO}
      REPLICA_KEY: ${SERVICE_PASSWORD_64_MONGOKEY}
      # Vercel's MONGODB_URI, only so the data can be copied from Atlas (section 5); delete it a month after cutover
      ATLAS_MONGODB_URI: ${ATLAS_MONGODB_URI}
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
      test: >-
        mongosh --quiet -u root -p "$$MONGO_INITDB_ROOT_PASSWORD" --eval "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] }).ok }"
      interval: 10s
      start_period: 30s
volumes:
  mongo-data:
```

2. Tick **Connect To Predefined Network** (so the app can reach it) and **Save**. Give it no domain and no port:
   the database is never reachable from the internet.
3. **Environment Variables**: paste Vercel's `MONGODB_URI` value into `ATLAS_MONGODB_URI`. Leave
   `SERVICE_PASSWORD_MONGO` and `SERVICE_PASSWORD_64_MONGOKEY` as Coolify made them, and never change them later:
   the first start writes them into the data.
4. **Deploy**. It is ready when it shows *Running (healthy)*, about a minute.
5. Note two things for the app: the container's name (`mongodb-` and a string of letters, shown on the service's
   page and in its Terminal list) and the value of `SERVICE_PASSWORD_MONGO`.

## 4. The app (Coolify)

1. Coolify → Agarwal Online → production → **+ New → Git Repository (with GitHub App)** → the GitHub App →
   `AgarwalOnline` → branch **`hostinger`** → Build Pack **Dockerfile** → **Continue**.
2. **General**: Domains `https://staging.agarwalonline.in`, Ports Exposes `3000`. **Save**.
3. **Environment Variables**: the table below. *Developer view* takes them all at once as `NAME=value` lines.
   On `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` tick **Available at Buildtime** (older Coolify calls it *Build
   Variable*).
4. **Persistent Storage → + Add → Volume**: name `uploads`, destination path `/app/.local/uploads`. It must be a
   volume, not a folder on the server, or the app can't write photos into it. Without it every deploy loses them.
5. **Healthcheck**: leave Coolify's own check **off**. Its HTTP check runs `curl`/`wget` inside the container, and the
   image has neither, so every deploy would count as failed. The Dockerfile's `HEALTHCHECK` already calls
   `/api/health` with Node, and Coolify uses that one when its own is off.
6. **Advanced**: tick **Include Source Commit in Build** (it becomes the deployment id, so a page left open across
   a deploy reloads instead of failing).
7. **Deploy**. The first build takes about three minutes (**Deployments** shows the log). It's done when the app
   shows *Running (healthy)*. Every push to `hostinger` deploys again by itself.

### Environment variables

Copy **every** variable Vercel's production has, with these exceptions:

| Variable | Value |
|---|---|
| `MONGODB_URI` | **different**: `mongodb://root:<SERVICE_PASSWORD_MONGO>@<mongodb container name>:27017/agarwal?authSource=admin&directConnection=true` (`directConnection=true` because the replica set calls itself `localhost`) |
| `APP_ORIGIN` | `https://staging.agarwalonline.in` until cutover, then `https://agarwalonline.in` |
| `APP_REGION` | new: `mumbai` (labels the speed logs) |
| `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | **add at cutover**: no emails from a copy of real data |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | **add at cutover** (same values as Vercel, or phones stop getting notifications): no notifications to real shoppers from the rehearsal |
| `GA_MEASUREMENT_ID` | **add at cutover**, so the rehearsal doesn't count as visits |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **add at cutover**: Google only lets sign-in back to agarwalonline.in |
| `ONLINE_PAYMENTS`, `RAZORPAY_*` | only if they're set at Vercel, and then **at cutover** |
| `CLOUDINARY_*`, `ATLAS_SEARCH_ENABLED`, `SEED_DEMO`, `PDF_CHROME_PATH`, `VERCEL_*` | **leave out**: photos go on the server's disk, search is built in, the image has its own Chromium |

Keep `AUTH_SECRET`, `BETTER_AUTH_SECRET` (and `BETTER_AUTH_SECRETS` if set) exactly as at Vercel, or everyone is
signed out at cutover. If Vercel has no `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, make one with
`openssl rand -base64 32`. `MOCK_OTP` must be `false`.

### Scheduled tasks (added at cutover; times are UTC, as on Vercel)

Coolify → the app → **Scheduled Tasks → + Add**, one per line (they run inside the app):

| Command | Schedule | India time |
|---|---|---|
| `node scripts/cron.mjs stock-report` | `30 * * * *` | every hour at :00 (low-stock email at the owners' hour, back-in-stock, basket reminders) |
| `node scripts/cron.mjs expire-reservations` | `0 21 * * *` | 02:30 |
| `node scripts/cron.mjs retention` | `30 21 * * *` | 03:00 |
| `node scripts/cron.mjs publish-scheduled` | `30 0 * * *` | 06:00 |

None during the rehearsal: they send emails and notifications.

## 5. Moving the data

Both steps only **read** Atlas and Cloudinary; nothing there changes, so the live shop is unaffected. Both can run
again at any time: the database copy replaces what's on the server, and the photo move skips photos already moved.

### 5a. The database: Atlas → the server

Coolify → the database → **Terminal** → the `mongodb` container → paste:

```bash
DB=$(printf '%s' "$ATLAS_MONGODB_URI" | sed -E 's#^[^/]*//[^/]*/?##; s#\?.*##'); DB=${DB:-test}
mongodump --uri="$ATLAS_MONGODB_URI" --db="$DB" --archive --gzip \
  | mongorestore --uri="mongodb://root:$MONGO_INITDB_ROOT_PASSWORD@localhost:27017/?authSource=admin&directConnection=true" \
      --archive --gzip --drop --nsFrom="$DB.\$c\$" --nsTo='agarwal.$c$'
```

- It copies the shop's database (whatever it's called on Atlas; the app uses `test` when the address names none)
  into `agarwal` on the server, with its indexes, replacing any collection already there. Nothing touches disk
  in between and no password is typed: both come from the container's own settings.
- Good when the last line reads `… document(s) restored successfully. 0 document(s) failed to restore.` A few
  seconds to a minute.
- *"connection refused"* or *"not allowed"* → Atlas → **Network Access** → add `191.215.50.86`.
- Atlas's free tier allows this (only the `admin` database and `--oplog` are off limits) and counts it against its
  10 GB a week of data out, of which a copy of this shop uses a small part.
- Tested on 14 December on a throwaway database: the rename, the replace (an old document went away), the unique
  index, and a second run giving the same result.

### 5b. The photos: Cloudinary → the server

**First check the app's `MONGODB_URI` is the server's database** (host `mongodb-…`, never `….mongodb.net`). On
14 December staging had Vercel's address by mistake, the move rewrote the live shop's photo addresses to `/media/…`
and its photos were broken for about two hours until they were put back. The script now refuses an Atlas address.

Coolify → the app → **Terminal**:

```bash
node scripts/migrate-photos-to-disk.mjs           # only looks: how many photos, where they are used
node scripts/migrate-photos-to-disk.mjs --apply   # downloads each one, makes the four widths, rewrites the addresses
```

- Each Cloudinary address in every collection (products, order lines, settings, team photos…) is replaced:
  public photos by `/media/<name>`, private ones (complaints, packing, deliveries) by `/api/evidence/<id>`,
  which still needs a sign-in.
- The first run downloads every photo once, so it takes some minutes. The list of moved photos lives in the
  photos volume, so after the next database copy the same command only downloads photos added since.
- *"Failed (left on Cloudinary…)"* → run `--apply` again. *"Mentioned in text only"* → a document has a Cloudinary
  address inside a longer text; look at it by hand.

## 6. Backups (before the cutover, not after)

Atlas M0 has no backups today, and the server has none of its own (Hostinger's weekly backups are off). The
scripts are in `ops/backup/` and were tried on the server against a throwaway database (14 Dec 2026).

- **Database**: `backup-db.sh` every hour. One consistent dump (`mongodump --archive --gzip --oplog`) made inside
  the MongoDB container with its own password, checked (valid gzip, over 1 KB), kept on the server for 48 hours
  and copied to Cloudflare R2: every hour's for 14 days, the first of each day for 90. R2 encrypts what it stores.
- **Photos**: `backup-photos.sh` every night, `rclone copy` of the uploads volume to R2. Copy, not sync: a photo
  deleted on the server stays in R2.
- **Restore check**: `restore-check.sh` restores the newest dump into a scratch database (`restore_check`),
  compares every collection's count with the live one and drops the copy. Once before cutover, then monthly.
  A backup nobody has restored doesn't count.
- **Uptime**: an outside monitor (UptimeRobot or Better Stack, free) calls `https://agarwalonline.in/api/health`
  every minute and emails or phones the owner. A second, "heartbeat" check takes `HEARTBEAT_URL` from the
  backup script and alerts when an hourly backup fails or stops arriving.

Setting up, once. From a computer with this repository: `scp -r ops root@<server>:/opt/agarwal/` (after
`ssh root@<server> mkdir -p /opt/agarwal`), and again whenever the scripts change. Then on the server (root):

```bash
apt-get install -y rclone
rclone config                     # a remote named r2: type s3, provider Cloudflare, an R2 key for one bucket
cp /opt/agarwal/ops/backup/agarwal-backup.env.example /etc/agarwal-backup.env && chmod 600 /etc/agarwal-backup.env
nano /etc/agarwal-backup.env      # the mongodb-… container, the …-uploads volume, r2:<bucket>, the heartbeat URL
/opt/agarwal/ops/backup/backup-db.sh && /opt/agarwal/ops/backup/restore-check.sh
crontab -e                        # add the two lines below
```

```
0 * * * *   /opt/agarwal/ops/backup/backup-db.sh     >/dev/null 2>&1
30 21 * * * /opt/agarwal/ops/backup/backup-photos.sh >/dev/null 2>&1
```

The scripts write `agarwal-backup` lines to the system log (`journalctl -t agarwal-backup`). Also switch on
Hostinger's own weekly backups (hPanel → VPS → Backups) and take a snapshot before cutover: they cover the
server itself, Coolify and its settings, which the dumps don't.

## 7. Rehearsal on staging.agarwalonline.in

1. Sections 2–4 (no scheduled tasks; the "at cutover" variables left out).
2. Section 5: copy the database, then move the photos.
3. Click through on a phone: home, categories, search, a product's photos, basket, sign-in, a test order (cancel
   it: the cutover copy wipes it anyway), the staff pages, a bill PDF, uploading a product photo, Settings.
4. Backups running, and one restored into a scratch database and checked.
5. When the rehearsal is done, take the customers out of staging's copy: in the staging app's Terminal,
   `node scripts/scrub-staging.mjs` (counts only), then `node scripts/scrub-staging.mjs --apply`. Customers become
   "Shopper …" with no phone, email or sign-in; every push subscription, session and notification goes; staff,
   products and orders' totals stay. It refuses to run unless `APP_ORIGIN` is `staging.…` and the database is not
   Atlas. Staging also keeps no live mail, push or Google keys: leave `SMTP_*`, `VAPID_*`, `GOOGLE_*` and
   `GA_MEASUREMENT_ID` out of its variables, so nothing it does can reach a real person.

## 8. Cutover night (late, when nobody orders; the shop is closed for about ten minutes)

A day before: lower the TTL of `A @` and `CNAME www` to 300 seconds, and **write down or screenshot the current
DNS records** (they are the way back). On 14 December they were `A @ → 216.198.79.1` and
`CNAME www → efd8fed138854075.vercel-dns-017.com` (Vercel), and `A staging → 191.215.50.86`.

1. **Vercel → the project → Settings → General → Pause Project.** Shoppers see a "paused" page and nothing more is
   written to Atlas; Vercel's scheduled jobs stop with it.
2. **Copy the database** (5a): tonight's data replaces the rehearsal's.
3. **Move the photos** (5b, `--apply`): only those added since the rehearsal.
4. **Coolify → the app**: Domains `https://agarwalonline.in,https://www.agarwalonline.in`, *Direction*
   **Redirect to non-www**; `APP_ORIGIN` → `https://agarwalonline.in`; add the "at cutover" variables; **Redeploy**
   and wait for *Running (healthy)*.
5. **DNS**: `A @ → 191.215.50.86`; delete the `www` CNAME and add `A www → 191.215.50.86`. Leave MX and the TXT
   records (SPF, DKIM, DMARC) alone: email stays at Hostinger.
6. Coolify fetches the HTTPS certificate once DNS points at the server (a minute or two). On a phone, over mobile
   data: `https://agarwalonline.in` opens, `/api/health` says ok, sign in, place one cash-on-delivery order and
   cancel it, the order email arrives, the Android app opens without an address bar
   (`/.well-known/assetlinks.json` loads).
7. Add the **scheduled tasks** (section 4).
8. Next day: merge `hostinger` into `dev`, then the usual dev → main pull request; then switch the Coolify app's
   branch to `main`. Remove the `staging` DNS record.

**Way back** (decide within hours, not days): put the DNS records back as written down, and **Resume Project** in
Vercel (it serves again within minutes, no redeploy). Atlas still has everything up to step 1; anything written on
the server since then (orders, sign-ups, new photos) has to be copied back by hand.

After a month without trouble: cancel Vercel Pro, then delete Cloudinary and the Atlas cluster after a final
export, and remove `ATLAS_MONGODB_URI` from the database's variables.
