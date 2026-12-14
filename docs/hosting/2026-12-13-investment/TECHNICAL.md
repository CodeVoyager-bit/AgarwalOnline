# Technical plan: database, photos, many clients, security, backups, migration

Part of the 13 December 2026 investment decision ([README](README.md)). This was read-only: nothing has been deployed, bought or moved.

---

## 1. The first audit's findings, re-checked on 13 December

| Finding | Still true? |
|---|---|
| Next.js 16 App Router, React 19, Mongoose 9 on driver 7.5, better-auth, Node 22 | Yes (`package.json`, `.nvmrc`) |
| 52 models | Yes (52 distinct `mongoose.model(...)` names) |
| 27 Vercel cron entries | Yes (`vercel.json`) |
| Vercel-specific code | Yes, the same five places: `waitUntil` (`shop-cache.ts:1`), `attachDatabasePool` and `VERCEL_DEPLOYMENT_ID` (`connect.ts:1,19`), `VERCEL_REGION` (`perf.ts:147`), `VERCEL` (`pdf.ts:34`) |
| No transactions or change streams; Atlas Search optional with a fallback | Yes |
| Cloudinary custom loader; no Vercel image optimisation | Yes |
| Image widths | **Changed 12 Dec:** now 320 / 640 / 1280 / 1600 (`next.config.ts`, uncommitted). The brief's 1,080 would fall just short of most phones (a 412-px screen at 2.6× needs 1,082 px), so they'd fetch 1600 instead |
| Vercel and Atlas both in Mumbai | Yes: live responses today came from `bom1::bom1` |

**New finding for self-hosting:** Next.js's own self-hosting guide says that when two copies of the app overlap (a rolling deploy), or when a page stays open across a deploy, two settings are needed:
- the same `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` for every build;
- a `deploymentId`.

Without them, actions fail with "Failed to find Server Action". The shop's basket and checkout are server actions, and the Android app keeps pages open, so both are needed (section 14). Vercel handles this for us today.

## 2. Fresh live baseline (measured 13 Dec 2026, 07:24 UTC)

- **Method:** 25 sequential loads per page, 0.4 s apart, read-only, as a guest, from your own internet connection.
- **What's measured:** time to first byte, with compression.

| Page | Min | Median | p90 | Max |
|---|---:|---:|---:|---:|
| `/` | 0.12 s | **0.18 s** | 0.22 s | 1.34 s |
| `/catalog` | 0.13 s | **0.16 s** | 0.22 s | 0.29 s |
| a product page | 0.12 s | **0.16 s** | 0.24 s | 0.31 s |
| `/api/catalog/all` (CDN-cached) | 0.05 s | 0.06 s | 0.06 s | 0.57 s |

- This is **faster than the 8 December figure (0.32 s median)**.
- **Not re-measured:** the cold start after a quiet spell (3.57 s on 12 November), and signed-in pages.
- **What it means:** on warm pages there's almost nothing left for any host to win. A VPS can still remove cold starts, and the staging test (section 13) measures that.

---

## 3. Database strategy

### Atlas free plan limits (Atlas docs, checked 13 Dec)

| Limit | Value |
|---|---|
| Storage | 512 MB |
| Operations | 100 a second, throttled beyond that |
| Connections | 500 |
| Data transfer | 10 GB in and 10 GB out per rolling 7 days, throttled beyond that |
| Idle | paused after 30 days with zero connections |
| Backups | **none by default** |

- **New: Atlas free-cluster backup is a private preview.** A review site says it takes daily snapshots, keeps 4, and costs $0.10 a day (up to $3 a month). It needs a card on file and is rolling out gradually.
- **Look in Atlas → Backup.** If it's offered, it's a cheap first safety net. **It doesn't replace an independent copy**: it's the same company and the same account.

**The "20–25 signed-in shoppers" ceiling:**
- It came from October: about 13 database operations per signed-in page against the 100-a-second limit.
- Since then, N+1 batching (7 Dec), the 30-second staff header cache, and stock reads moved off the critical path have all **lowered** operations per page, but nobody has re-counted them.
- On a single VPS, one shared shop cache would lower guest reads further.
- **Status: probably higher now, unverified.** The staging load test counts operations per signed-in page.

### Would MongoDB on the VPS make the shop faster?

| Setup | One database round trip | A page's database wait (3–5 waits in a row) | Notes |
|---|---|---|---|
| Vercel Mumbai → Atlas Mumbai (today) | ≈ 1–2 ms (estimate) | ≈ 5–10 ms | Measured total first byte today: 0.16–0.18 s |
| Hostinger Mumbai → Atlas Mumbai | ≈ 1–5 ms, **measure it** | ≈ 5–25 ms | Different networks; depends on Hostinger's routing |
| Hostinger → MongoDB on the same VPS | < 0.5 ms | ≈ 1–2 ms | Shares 2 vCPU and 8 GB with Next.js |
| Hostinger app VPS → separate database VPS | ≈ 0.5–2 ms within the same data centre | ≈ 2–10 ms | Two servers to look after |

**Verdict: a local database saves single-digit milliseconds on a 160-ms page.**
- It does **not** solve a performance problem we have today.
- What it **does** remove is Atlas's caps: operations a second, 512 MB, and weekly transfer.
- The cost is that the database then competes with Next.js for CPU and memory, and becomes ours to look after.

**So:** move the shop's database **when the caps bite** (a staging load test or Atlas's metrics show throttling), not before.

### Options for the agency

| | A. Atlas per client | B. One shared MongoDB per server | C. One MongoDB container per client | D. Separate database VPS | E. Hybrid |
|---|---|---|---|---|---|
| What it is | Each client gets their own Atlas project (one free cluster each), **ideally in the client's own Atlas account** | One `mongod` on the client server; a database plus a user per client | Separate container, volume and user per client | Apps on one VPS, MongoDB on another | Shop stays on Atlas; small clients use B; big clients get their own Atlas or server |
| RAM cost | 0 on our server | ≈ 0.3 GB + a shared cache (1–2 GB) | ≈ 0.3–0.5 GB **per client** | a second server | — |
| Our upkeep | none (Atlas runs it) | one server's upgrades and backups | many instances to upgrade | two servers | mixed |
| Isolation | strong (separate accounts) | database-level users and roles; one heavy client slows the rest | process-level; still one kernel and one disk | — | — |
| High availability | 3 copies | **none** (one node) | none | none, unless a replica set across servers | — |
| Backups | none on free (preview, or our own dump) | ours | ours, per container | ours | — |
| Leaving | client already owns it | dump that database | dump that container | — | — |
| **Verdict** | **Best default for clients who'll grow or hold customer data** | **Best for small apps** (gyms, catalogues, booking) | Only for a client who pays for it | Not justified below ~20 dynamic apps | **Recommended overall** |

- **A single-node replica set is not high availability.** It only enables transactions and change streams. If that one server stops, the database stops.
- **MongoDB licence (SSPL):** MongoDB's FAQ says the condition in section 13 applies to offering **MongoDB itself as a service** to third parties. Running MongoDB as the database behind applications you build and host for clients isn't that, according to MongoDB staff answers in their forums and Percona's reading. **Don't sell clients raw database access.** Get a short legal review before scaling this.
- **Versions:** use MongoDB 8.x Community in Docker. **Not** Hostinger's one-click MongoDB 4.4, which stopped getting fixes in 2024.

### Moving the shop's database, when the time comes

Don't do this without your approval.

1. **Inventory** in Atlas: collection sizes, index sizes, document counts. List every index (`getIndexes`) for all 52 models.
2. **Rehearsal on staging:**
   - `mongodump --archive --gzip` from Atlas, then `mongorestore` into MongoDB 8 on the VPS.
   - Compare document counts for every collection, and compare the indexes.
   - Run the app against it: sign-in, basket, checkout (test data), a stock change, an order status change, search, a bill PDF, a cron run.
   - Time the whole thing.
3. **Live move**, at about 2 a.m.:
   - Show a short "closed for maintenance" notice, so no orders come in.
   - Final dump and restore; counts compared.
   - Switch `MONGODB_URI` to the local database with a password user, and restart.
   - Smoke test.
   - Expect about 10–20 minutes of downtime; the rehearsal gives the real figure.
4. **Rollback:** keep Atlas untouched and read-only for 7 days.
   - Within that time, writes made on the VPS since the move can be dumped and restored back into Atlas (orders, users, stock).
   - Point `MONGODB_URI` back and restart.
   - Practise this once on staging too.
5. **Before the move:** hourly backups to R2 must be running and a restore must have been tested.

---

## 4. Photos

**Current widths, checked against the app:** 320 / 640 / 1280 / 1600. They come from the `sizes=` attributes in `src/components/*` and the 1600-px upload cap in `photo-input.tsx`.

### A reusable image module for every app

1. **Upload:** check the size (≤ 4 MB) and the MIME type, then check the actual file contents.
2. **Re-encode with Sharp:** fix rotation, strip metadata, and convert to WebP at 320/640/1280/1600. Re-encoding also removes anything hidden in the file. Refuse SVG uploads.
3. **Store** at `<client>/<product>/<hash>-<width>.webp` in R2, in a bucket per client, with a token that can only reach that bucket.
4. **Serve** through Cloudflare's CDN on a custom domain. Files never change (the hash is in the name), so they can be cached for a year. A new photo gets a new name, so there's nothing to clear from the cache.
5. **Save** the photo's key in the database; a `next/image` loader picks the right width.

Building it once takes about 2–3 days, then about half a day per app. **For new client apps, use this instead of Cloudinary:** each photo is resized once at upload, so there's no monthly resize allowance to run out.

### One agency R2 account or client-owned accounts?

**R2's free allowance is per Cloudflare account, not per bucket:** 10 GB stored, 1 million writes and 10 million reads a month.

- **One agency account:** easier to run, with a scoped token per client. Beyond 10 GB it costs $0.015 per GB a month, which is trivial (below).
- **Client-owned accounts:** cleaner when a client leaves.
- **Custom domains:** an R2 custom domain must be a domain on the same Cloudflare account. So client photos are served from the agency's own domain (`img.<agency-domain>/<client>/…`), unless the client's domain is moved into your Cloudflare account.

| Client apps | Photo storage (≈ 1 GB per app, average) | R2 cost a month | Delivery |
|---:|---:|---:|---|
| 1 | 1 GB | ₹0 | free (no egress charges); the CDN cache absorbs most reads |
| 5 | 5 GB | ₹0 | free |
| 10 | 10 GB | ₹0, at the free limit | free |
| 20 | 20 GB | ≈ ₹15 | free |
| 50 | 50 GB | ≈ ₹55 | free |

Writes: 4 sizes per photo, so 1 million free writes ≈ 250,000 photo uploads a month. The free allowance runs out on **storage at about 10 apps**, and that's a cost of rupees, not thousands.

**The shop:** stay on Cloudinary with the new widths. Move to this module if the Cloudinary dashboard still shows more than about 20 of 25 credits a month after the change.

---

## 5. Hosting many clients: platform and isolation

### Deployment platforms

| | Coolify | Dokploy | CapRover | Portainer CE | CloudPanel | Docker Compose + Caddy |
|---|---|---|---|---|---|---|
| Licence | Apache-2.0 (free) | Core Apache-2.0 since Jan 2026; enterprise parts proprietary; **no reselling Dokploy itself** | Apache-based, possibly with extra terms (unverified) | zlib (CE) | free | — |
| Deploy from git, automatic HTTPS, many apps | yes | yes | yes | no (container manager only) | sites, not containers | by hand |
| Preview deployments | yes (GitHub app) | yes | no | no | no | by hand |
| Rollback | redeploy an earlier image | yes | yes | — | — | by hand |
| Several servers from one panel | yes | yes | cluster | yes | no | — |
| Database backups to S3/R2 | yes | yes | no | no | some | by hand |
| Roles | admin/member per team (no per-app permissions, per a Hetzner write-up) | similar | single admin | some | some | — |
| Minimum it needs | 2 cores, 2 GB | similar | ~1 GB | small | small | none |

**Choose Coolify:**
- It's the closest to Vercel.
- It manages a future second server from the same panel.
- It backs databases up to R2.
- Its licence carries no reselling worries for this use.

**Rules for running it:**
- Use **its** proxy (Traefik) and don't add Caddy or nginx in front: one reverse proxy only.
- Budget about **1 GB of RAM** for Coolify itself (its own database, Redis, realtime service and proxy). That's an estimate; measure it on day one.
- **Build the shop's images in GitHub Actions**, not on the server. A Next.js build peaks at 2–4 GB and burns CPU credits.
- Small client apps can build on the server off-peak.
- Apps keep running if Coolify itself goes down.

**Plain Docker Compose** costs nothing in memory, but every app's HTTPS, deploys and rollbacks are then manual. Worth it only on a KVM 1 that runs just the shop.

### What clients get

- **Never** Coolify, SSH, the Hostinger account or root. Coolify's roles are team-wide, not per app.
- Clients get **their app's own admin panel**, a monthly uptime/backup note, and their code in **their own GitHub repository** with you as a collaborator. That keeps leaving simple.
- On the server, each client gets:
  - a separate Docker network;
  - separate secrets;
  - a separate database user that can reach only its own database;
  - a separate R2 token;
  - CPU and memory limits per container;
  - containers that run as non-root users.

### What Docker can't isolate

- Containers share the server's kernel, disk and network card.
- A container-escape bug, or a mistake such as mounting the Docker socket, reaches everything on the server.
- One app's heavy disk use slows the others.

**So:**
1. **The shop never shares a server with client apps.** It has the most customer data and the most revenue.
2. **Give a client their own server (or Atlas plus their own small VPS)** if they handle payments or sensitive personal data (health, money, identity documents), get real traffic, or pay for it.

---

## 6. How many apps fit

### Users, sessions and requests per second

A local app with **1,000 monthly active users**, each visiting about 4 times a month:
- ≈ 133 visits a day;
- in the busiest hour, about 15% of those, ≈ 20 visits;
- each visit about 5 minutes and 15 pages, so **≈ 2 people at once** and **≈ 0.1–0.2 requests a second**.

**At these sizes, CPU is almost never the limit. Memory is**, because every app is a process that's always running. All of these are assumptions; the staging test measures real numbers.

### Memory per part (estimates; measure in staging)

| Part | Normal | Peak |
|---|---:|---:|
| Linux and Docker | 0.6 GB | 0.6 GB |
| Coolify (with its database, Redis, realtime and proxy) | ≈ 1.0 GB | 1.2 GB |
| The shop's Next.js | 0.5 GB | 0.9 GB, + 0.4 GB while Chromium draws a PDF |
| Small Next.js app (50–200 users) | 0.2 GB | 0.35 GB |
| Medium shop app (500–1,000 users) | 0.35 GB | 0.6 GB |
| Static site | 0 on Cloudflare Pages (≈ 20 MB if served from the VPS) | — |
| Shared MongoDB | 0.3 GB + cache (set 1–2 GB) | — |
| Shared PostgreSQL | 0.2–0.4 GB | — |
| n8n | 0.3–0.5 GB | — |
| Backup run (dump + restic) | brief 0.2–0.5 GB | — |
| A Next.js build **on** the server | 2–4 GB (**avoid**) | — |

Each server keeps **25% of its memory spare**.

| Server | Left for apps, with Coolify | …and with shared MongoDB |
|---|---:|---:|
| KVM 1 (4 GB) | ≈ 1.4 GB; Coolify is tight, plain Docker leaves ≈ 2.4 GB | — |
| KVM 2 (8 GB) | ≈ 4.4 GB | ≈ 2.9 GB |
| KVM 4 (16 GB) | ≈ 10.4 GB | ≈ 8.0 GB |
| KVM 8 (32 GB) | ≈ 22.4 GB | ≈ 18.8 GB |

**The shop's own server (KVM 2):** the shop at peak (1.3 GB) + a staging copy (0.6) + n8n (0.5) ≈ 2.4 GB, which fits with Atlas. With MongoDB moved on too (+1.5 GB) it's ≈ 3.9 GB, which still fits (4.4).

### Client server

Mix assumed: 40% static (on Pages, so 0 on the server), 45% small apps, 15% medium apps. Shared MongoDB on the server, peak memory used.

| Client sites | Small + medium apps on the server | RAM needed | Fits on | CPU |
|---:|---|---:|---|---|
| 3 | 1–2 + 0–1 | ≈ 0.7 GB | KVM 1 (plain Docker) | idle |
| 5 | 2 + 1 | ≈ 1.3 GB | KVM 1 (tight) / **KVM 2** | idle |
| 10 | 5 + 1–2 | ≈ 2.6 GB | **KVM 2**, near its 2.9 GB | low |
| 15 | 7 + 2 | ≈ 3.7 GB | KVM 4 | low |
| 20 | 9 + 3 | ≈ 5.0 GB | KVM 4 | low |
| 30 | 13–14 + 4–5 | ≈ 7.5 GB | KVM 4 (full) → KVM 4 + KVM 2, or KVM 8 | moderate at peaks |
| 50 | 22–23 + 7–8 | ≈ 12.5 GB | KVM 8 or 2 × KVM 4 | moderate |

**When several sites peak at once:**
- It's the shop's sales and festival rushes that matter. Small apps add almost nothing.
- Database connections: give each small app a pool of 3–5. 50 apps × 5 = 250 connections ≈ 0.25 GB inside MongoDB, which is fine.

**Upgrade or add a server when any of these holds for a week:**
- memory in use (excluding cache) > 75%, or swap is being used;
- CPU steal > 5%, or CPU credits trending to zero;
- disk > 70%;
- warm p95 first byte > 500 ms;
- MongoDB cache constantly evicting.

---

## 7. Deployment template, per app

1. **Repository:** each app has its own (client-owned where possible), containing a `Dockerfile` (Next.js `output: "standalone"`, non-root user, healthcheck), `.dockerignore` and `.github/workflows/deploy.yml`.
2. **Build in GitHub Actions:** tag the image with the git commit, push it to GitHub Container Registry (GHCR), then call Coolify's deploy webhook.
3. **Coolify pulls the image and checks its health before switching traffic.** The old version keeps running if the new one fails. Rollback = redeploy the previous tag.
4. **Secrets** live only in Coolify, plus GitHub Actions secrets for build-time values. Never in the repo or in logs. Next.js build-time public variables (`NEXT_PUBLIC_*`) must not hold secrets.
5. **Per container:** memory and CPU limits, logs kept 14 days with size caps, and a backup schedule.

**GitHub's free limits:**
- **Actions:** free minutes for private repositories. Review sites say the allowance moved to a $12-a-month credit on the Free plan from 28 October 2026; the official page still describes a plan-based minute quota. A Next.js build takes ≈ 4 minutes, so about 20 deploys an app a month ≈ 80 minutes. A few hundred dollars' worth of free minutes covers ~20+ apps (estimate). Check the billing page.
- **Private GHCR storage:** older plan pages show 500 MB on the Free plan, which is about 2–3 Next.js images. Keep only the last 3 tags per app. If it's still not enough, run a private registry container on the server (tiny), or build client apps on the server off-peak.

---

## 8. Cheaper managed hosting, reconsidered

- **Chromium on managed hosting:** untested (Hostinger's page doesn't mention headless browsers). The bundled `@sparticuz/chromium` carries its own libraries and might run.
- **Replace Chromium with `@react-pdf/renderer` or PDFKit:**
  - about 2–4 days to rebuild the bill layout;
  - risk of small layout differences, and Marathi text needs an embedded Devanagari font;
  - **gain: about 0.4 GB less memory at peak and no browser to maintain.**
  - **Not worth it for the shop on a VPS.**
  - **Worth it as the default for new client apps**, so they never need Chromium.
- **A separate PDF service** (Chromium on the VPS, called from Vercel): extra moving parts. No.
- **Managed hosting for small client apps:**
  - The Business plan's 120 processes and threads, at about 10–11 per app, with `www` running a second copy, means **3–4 small apps** in practice (redirect `www` at DNS).
  - ≈ ₹249 a month for all of them.
  - Viable for tiny apps **without PDFs, background jobs or their own database** (use Atlas).
  - Fewer moving parts for us, but a second hosting model to remember.
  - **Optional, not part of the main plan.**

---

## 9. What else to run on the VPS

| Service | Value | Needed now? | Memory | Where |
|---|---|---|---:|---|
| Staging copy of the shop | test every change before it goes live | **yes** | 0.6 GB | shop server |
| External uptime monitor (a free hosted service) | alerts you even when the VPS is down | **yes** | 0 | **outside** |
| Restic backups to R2 | independent, encrypted copies | **yes** | brief | each server |
| n8n | daily sales/stock reports, WhatsApp messages, Tally export | useful, after the move | 0.3–0.5 GB | shop server |
| MongoDB (shared) | client databases | when the first client app needs one | 1.5–2 GB | client server |
| PostgreSQL | only for a client app that needs it | not yet | 0.3 GB | client server |
| Redis / job queues | the in-memory cache already does this job | no | — | — |
| Self-hosted Grafana/Prometheus | over-sized for this | no | 1 GB+ | — |
| MinIO | R2 does it better | no | — | — |
| AI orchestration, analytics stacks | only with a concrete use | no | — | — |

**n8n for the shop:**
- **Partly duplicate:** low-stock emails, basket reminders, back-in-stock alerts and staff exports already run as the shop's scheduled jobs.
- **New:**
  - WhatsApp order updates through a WhatsApp Business API provider (paid per message);
  - a daily summary to the owners;
  - a CSV export for Tally Prime import (Tally itself runs on a Windows PC, so integration means files or Tally's local XML interface).

**n8n licence (Sustainable Use License):**
- Allowed: using it to deliver results to clients, where clients **don't** see or edit n8n.
- **Not allowed:** hosting n8n for clients to build their own workflows, or charging for access to it.
- Ask `license@n8n.io` in writing before selling automation services on it.

---

## 10. Security model

### Server
- SSH keys only, with root login and password login off.
- Firewall open on ports 22, 80 and 443, with 22 limited to your IP if practical.
- Automatic security updates and fail2ban.
- Hostinger's firewall in hPanel as a second layer.

### Docker
- Containers run as non-root users, read-only where possible, with no privileged containers. Only Coolify gets the Docker socket.
- Memory and CPU limits per container.
- A separate network per client, and MongoDB never on a public port.

### Secrets
- Stored only in Coolify and GitHub Actions secrets, and in a password manager for recovery.
- Rotated when a client leaves, and after any incident.

### Edge
- Cloudflare free plan:
  - its CDN and DDoS protection;
  - the Free Managed Ruleset;
  - one rate-limit rule, on the sign-in actions.
- Traefik trusts only Cloudflare's address ranges.
- **The app reads the visitor's address only from the trusted header.** This fixes the problem found on 12 December in 3 files (section 14).

### Updates
- Dependabot or `npm audit` weekly.
- Container images rebuilt monthly for base-image fixes.

### Records
- Coolify keeps an audit log.
- Hostinger and GitHub accounts protected with 2FA.
- A short incident note for every incident.

### Indian law (get professional advice)
- **DPDP Act 2023 and its 2025 Rules** (being phased in):
  - each client is the "data fiduciary" and you are their "data processor";
  - sign a short data processing agreement with each client;
  - keep reasonable security safeguards;
  - help them report breaches.
- **CERT-In's 2022 directions**, as widely reported:
  - report certain cyber incidents within 6 hours;
  - keep system logs for 180 days.
  - Confirm with a lawyer whether and how these apply to you as a small host, and keep logs long enough.
- **GST:** registration once service turnover passes ₹20 lakh a year in Maharashtra. Ask your accountant, including about claiming back the 18% GST on Hostinger's invoice.

---

## 11. Failure scenarios

All recovery times are **targets that haven't been tested**. Stage 2 tests them before the shop moves.

| # | What happens | Impact | Prevention | How we find out | Recovery | Target time | Data lost |
|---|---|---|---|---|---|---|---|
| 1 | VPS crashes | every app on that server down | the shop on its own server; auto-restart for every container | external monitor → phone | reboot from hPanel; if the host is dead, a new VPS (Hostinger or elsewhere), restore Coolify config from git, data from Atlas/R2 | 15 min reboot; 2–4 h rebuild | Atlas: none. Local DB: since the last backup |
| 2 | Disk full | writes and deploys fail | weekly image and log clean-up, log size caps, alert at 70% | disk alert | clean up, or upgrade the plan | 30 min | none |
| 3 | MongoDB down | sign-in and orders fail | memory cap, auto-restart | app `db.failed` logs; monitor on a database-backed page | restart; restore if needed | 5–30 min | none |
| 4 | Database corrupted | wrong or missing data | journaling, never let the disk fill, clean shutdowns | errors; count checks | restore the last good backup to a new database and switch to it | 1–2 h | up to the backup interval |
| 5 | Database or collection deleted by mistake | data missing | app user can't drop databases; no ad-hoc shell on production | errors or complaints | restore just that collection | 30–60 min | up to the backup interval |
| 6 | One client app uses all the CPU | others slow | CPU limit per container | CPU or steal alert | the limit holds; then talk to the client or move the app | minutes | none |
| 7 | One client app uses all the memory | — | memory limit: only that container is killed | out-of-memory events | raise the limit or move the app | minutes | none |
| 8 | Malicious upload | — | type check, contents check, Sharp re-encode, size caps, no SVG, stored in R2 and never run | — | delete the file, rotate that app's tokens | — | none |
| 9 | A client's credentials leak | that client only | secrets, database user and R2 token per client; 2FA everywhere | odd logs | rotate that client's secrets and review its logs | 1 h | depends |
| 10 | Deploy fails | none (the old version keeps running) | health checks | failed check | stay on, or redeploy, the previous image | 5 min | none |
| 11 | Coolify or Docker fails | apps keep running if only Coolify is down | config in git | panel unreachable | reinstall Coolify; restart containers | 1–2 h | none |
| 12 | Hostinger's India region goes down | everything on Hostinger | backups and config stored off Hostinger; written rebuild steps | external monitor | wait, or rebuild on another provider from git + R2 + Atlas | 4–8 h | up to the backup interval |
| 13 | Cloudflare outage | proxied sites unreachable | keep a DNS export; know how to switch records to DNS-only | monitor on another network | wait, usually short | as Cloudflare | none |
| 14 | A client leaves | — | offboarding policy ([README](README.md)) | — | export, hand over, delete after 30 days | 1–2 h of work | none |
| 15 | Subscription expires | everything on that server | auto-renew, valid card, reminders 30 and 7 days ahead | Hostinger's emails | renew. **Ask Hostinger** how long the grace period is before deletion | — | possibly everything |
| 16 | You're unavailable | slow recovery | a one-page runbook; a second trusted person with emergency access through a password manager; monitor alerts to both of you | alerts | the second person reboots, or follows the runbook | depends | — |

---

## 12. Backups and recovery for the whole agency

**Tool:** restic to Cloudflare R2. Encrypted on the server before upload, de-duplicated (so frequent backups stay small) and versioned.

| What | How often | Kept |
|---|---|---|
| The shop's database (`mongodump --archive --gzip \| restic backup --stdin`) | every 6 h while on Atlas (Atlas keeps 3 copies). **Hourly once it's on the VPS** | 48 hourly, 14 daily, 8 weekly, 6 monthly |
| Each client database | daily (hourly for client shops) | 14 daily, 8 weekly |
| Photos (when not on R2 already) | daily, changed files only | 30 days of versions |
| Coolify config, Dockerfiles, Compose, crontab | on every change, in git; Coolify's own backup to R2 daily | always |
| Environment variables | in the password manager, updated on every change | always |
| DNS | export after every change | always |
| The whole server | Hostinger's weekly backup (free); the paid daily add-on isn't needed | 2 |

**Separation:**
- one restic repository and password per client;
- write-only access from each server where R2 allows it, and pruning done from your own laptop;
- check whether R2's bucket locks can stop deletion for 30 days.

**Checks:**
- every backup run pings a free "dead man's switch" service, which alerts you if a backup **doesn't** happen;
- a restore test of the shop's database **every month**, and before any database move.

**How much data can be lost, for the shop:** at, say, 30–50 orders a day, a 6-hour gap could lose about 10 orders; an hour, about 2. Order emails or notifications to the shop may let lost orders be re-entered by hand; check that this is true. Hourly dumps of a database under 512 MB take a minute or two and little CPU.

**Cost:**
- 50 clients ≈ 50–150 GB of backups ≈ ₹70–200 a month in R2 (estimate).
- Today ≈ ₹0, within the free 10 GB.

---

## 13. Staging and benchmark plan

**Can't be done until a VPS exists:** everything in this section except the Vercel baseline.

**Set-up:**
- `staging.agarwalonline.in` (or a free test address) on the VPS;
- password-protected, marked `noindex`;
- **its own copy of the database**, never the live Atlas;
- crons and emails off;
- a second copy pointed at a copy of the data in Atlas, to compare "VPS + Atlas" with "VPS + local MongoDB".

**Tools:**
- k6 for load;
- Lighthouse/PageSpeed (phone profile) and WebPageTest (Mumbai);
- the shop's own `perf.minute` log lines;
- `docker stats` and `vmstat` (CPU steal) on the server.

**Pages:** home, catalogue, search, product, category, sign-in, basket, checkout, order placed, staff dashboard, photo upload, stock change, bill PDF.

**Steps:**
1. Cold start: first byte after 10 and 30 quiet minutes, on Vercel and on the VPS.
2. Warm: median, p95 and p99, 200 requests per page.
3. Load: 5, 10, 25, 50, 100 simulated shoppers, browsing and checking out on staging, 5 minutes each.
4. While under load: 10 bill PDFs at once, a cron run, a deploy and a backup.
5. Count database operations per signed-in page.
6. Round-trip time from the VPS to Atlas.

**Pass marks:**
- LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1;
- warm p95 ≤ 500 ms;
- errors < 0.1%;
- memory < 75%, CPU < 60–70%, no CPU steal;
- zero wrong or duplicate orders;
- a database restore and a rollback each done once, and timed.

**No load tests on the live shop** without your say-so.

---

## 14. Agarwal Online: every Vercel tie, file by file

| Area | File | Change |
|---|---|---|
| `waitUntil` | `src/lib/db/shop-cache.ts:1,106` | Off Vercel it does nothing harmful (the promise runs anyway on a long-running server); confirm on staging, or switch to Next's `after()` |
| `attachDatabasePool`, pool settings | `src/lib/db/connect.ts:1,133-140` | Only used when `VERCEL_DEPLOYMENT_ID` is set. The non-Vercel branch (min pool 1, idle 60 s) already suits a long-running server; consider a pool of 10 |
| Index build once per deploy | `connect.ts:19` | Off Vercel, indexes build at each start. Fine (starts are rare), or set a deploy id from the git commit |
| Region label | `src/lib/perf.ts:147` | `APP_REGION ?? VERCEL_REGION` (cosmetic) |
| Bill PDFs | `src/lib/documents/pdf.ts:34-41` | No code change: install Chromium and fonts (including Devanagari) in the image and set `PDF_CHROME_PATH` |
| 27 cron jobs | `vercel.json`, `src/app/api/cron/[job]/route.ts:26` | Coolify scheduled tasks (or crontab) calling `/api/cron/<job>` with `Authorization: Bearer $CRON_SECRET`, in UTC as now. **Turn off Vercel's crons at switch-over**, or jobs run twice |
| Visitor address and trusted proxy | `src/lib/auth/actions.ts:172`, `src/lib/assistant/actions.ts:32`, `src/app/api/catalog/suggestions/route.ts:12` | One shared helper that reads `CF-Connecting-IP` (behind Cloudflare) or the address Traefik sets; Traefik trusts only Cloudflare's ranges |
| Version skew during deploys | `next.config.ts` and the build | `deploymentId: process.env.DEPLOYMENT_VERSION` (git commit), and a fixed `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` for every build |
| Build output | `next.config.ts` | `output: "standalone"`; keep the Chromium file-tracing (harmless) |
| Sign-in and cookies | better-auth config, env | `APP_ORIGIN` unchanged. Copy the auth secret **exactly**, or everyone is logged out. Traefik passes `x-forwarded-proto` so secure cookies work |
| Android app | `public/.well-known/assetlinks.json` | Unchanged; check it's served as JSON after the move |
| Razorpay webhook | `src/app/api/payments/razorpay/*` | Same domain, so unchanged (payments are off anyway) |
| Photo uploads | `src/lib/evidence/service.ts` | Cloudinary keys set in production, so unchanged. Without them, files would go to `.local/uploads`, which must then be a mounted volume |
| Cache clearing | `src/lib/db/shop-cache.ts` | One container means one cache, better than today. During a deploy two copies overlap for seconds (stale by at most 60 s, as on Vercel today) |
| Health check | new `src/app/api/health/route.ts` | Cheap check, including a database ping, for Coolify |
| Environment | server | Copy every variable carefully, including `GA_MEASUREMENT_ID` (only on Vercel today), SMTP and `CRON_SECRET` |
| Privacy policy | `src/lib/legal/privacy.ts:87` | Name Hostinger as the website host instead of Vercel |
| Docs and tests | `docs/EXTERNAL-SERVICES.md`, `docs/ARCHITECTURE.md`, `tests/next-config.test.ts` | Update |
| New files | `Dockerfile`, `.dockerignore`, `.github/workflows/deploy.yml` | Build, push, deploy |

**Effort:**
- the shop: 3–4 days;
- the agency set-up (Coolify, templates, backups, monitoring): another 3–4 days;
- the image module: 2–3 days.

---

## 15. Two-year roadmap and how to leave

### Stage 0: before buying (₹0)
- Collect: the Vercel invoice and usage, Atlas collection sizes and metrics, Cloudinary after the width change.
- Put the width trim live.
- Set up backups (Atlas preview if offered, plus GitHub Actions → R2).
- Fix the visitor-address helper.
- Get Hostinger's answers ([README](README.md) questions).

### Stage 1: server
- Buy KVM 2 (India) → Ubuntu LTS, hardening, Coolify, an external monitor, restic → R2, staging.

### Stage 2: test, then move
- The section 13 plan.
- A restore and a rollback, each rehearsed.
- Move the shop.
- Keep Vercel (crons off) for one month as the way back.

### Stage 3: first clients
- Templates and the image module.
- Static sites to Pages.
- The **first paying app → its own client server**, bought on a sale (KVM 1 or KVM 2).
- Per-client limits, users and backups.
- An invoice and renewal tracker.

### Stage 4: growth
- Shared MongoDB on the client server.
- Move the shop's database when Atlas's caps bite.
- Photos to R2 when Cloudinary nears its limit.
- Add servers at the section 6 thresholds.

### Stage 5: month 22–24 renewal decision
- Compare the renewal price with a new sale plan, other providers, and Vercel.
- Look at real memory, CPU and upkeep hours.

### How to leave
- Everything is portable: Docker images, Compose/Coolify config in git, standard MongoDB dumps, photos in S3-compatible R2, DNS at the registrar or Cloudflare.
- **No Hostinger-only features are used.**
- Moving to any VPS is: new server → Coolify → restore → change DNS, about a day.

## Sources

- [MongoDB: Atlas free cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- [MongoDB: SSPL FAQ](https://mongodb.com/legal/licensing/server-side-public-license/faq)
- [Percona: Why SSPL is bad for you, part 2](https://www.percona.com/blog/2021/02/02/why-sspl-is-bad-for-you-part-2/)
- [n8n: licence FAQ](https://docs.n8n.io/n8n-community-license/community-license/license-faq)
- [Coolify: installation and requirements](https://coolify.io/docs/get-started/installation)
- [Hetzner: one-click self-hosting with Coolify](https://www.hetzner.com/blog/one-click-self-hosting-with-coolify/)
- [Dokploy: licence update](https://dokploy.com/blog/we-are-updating-dokploys-open-source-license)
- [Cloudflare: R2 pricing](https://developers.cloudflare.com/r2/pricing)
- [GitHub: Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub: Actions pricing update](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-GitHub-Actions/)
- [Hostinger: Node.js limits for web and cloud plans](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
- Next.js self-hosting guide: `node_modules/next/dist/docs/01-app/02-guides/self-hosting.md`
