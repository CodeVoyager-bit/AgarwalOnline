# Agarwal Online: hosting, database and photo costs

**Can Hostinger replace Vercel, MongoDB Atlas and Cloudinary, and should it?**

Written 12 December 2026 in answer to the 25-section research brief. This was a read-only study: nothing has been changed, bought, deployed or moved.

**How to read the numbers**
- **Measured** means taken on the live site or in this repository; the date is given.
- **Estimate** means worked out from published prices or typical figures, and never measured.
- Prices come from official pages where they could be found, otherwise from recent review sites (marked "review site"). **Check every price in the checkout cart before paying**: Hostinger's India prices change with each sale.
- Dollar prices are turned into rupees at an **assumed ₹90 per dollar** (not checked today), plus 18% GST.
- The Vercel cost of ₹2,000 a month is your figure.

**Information I didn't have** (each one could change a recommendation; section 21, Phase 1, lists how to get it):
- the Vercel invoice: seats and usage;
- how much space the Atlas database takes, and its data transfer now that compression is on;
- Cloudinary's usage page;
- monthly visits and peak traffic (Google Analytics);
- whether the shop is GST-registered (if it is, the 18% GST on an Indian Hostinger invoice may be claimable back; ask the accountant).

---

## A. Executive summary

**Recommended now: "Hybrid VPS" (architecture 6), only after a 2–4 week trial.**
- The website moves from Vercel to a Hostinger **KVM 2 VPS in India**.
- The database **stays on MongoDB Atlas** (free).
- Photos **stay on Cloudinary** (free).
- Nightly backups go to Cloudflare R2 (free).

| | Today | Hybrid VPS | Difference |
|---|---:|---:|---:|
| Cash a month (first 2 years) | ₹2,000 | ≈ ₹920 (₹22,061 paid upfront for 24 months) | **−₹1,080** |
| Cash a month (after renewal) | ₹2,000 | ≈ ₹1,415 | −₹585 |
| Cash per year (first 2 years) | ₹24,000 | ₹11,031 | **−₹12,969** |
| Including 1 hour a month of upkeep at ₹500 an hour | ₹2,000 | ≈ ₹1,420 | −₹580 a month |

**Why this one and not the alternatives:**
- **It saves money without risking the shop's data.** Orders, customers and stock stay on Atlas, which keeps three copies of them. If the VPS dies, nothing is lost: the site is rebuilt from GitHub in under an hour.
- **It removes Vercel's cold starts** (measured: about 3.5 s on the first visit after about 10 quiet minutes). It also replaces many separate server copies with **one** shared in-memory shop cache, which cuts the reads that pushed the free database past its weekly data limit.
- **It lets Atlas accept connections only from the VPS's fixed IP address.** Vercel needs Atlas open to every address.
- **It leaves room** for a staging copy and, later, n8n.

**When to go further:** move the database onto the VPS (architecture 5) **only when the free Atlas plan runs out**. That is the point at which Atlas would start to cost ₹850–3,200 a month (Flex) and the VPS saves that too. Until then, a database on one machine adds risk and saves nothing.

**What I'd change from my own first draft:** I first suggested putting everything on the VPS straight away. With the full brief's emphasis on reliability and the cost of upkeep time, the hybrid is the better first step.

**What it doesn't fix:** the free database still caps the shop at about 20–25 signed-in shoppers acting at once (load test, October 2026). That limit is Atlas's, not the host's.

**Main risks:**
- One server and no automatic scaling.
- Someone must own updates and monitoring.
- The low price needs 2 years paid upfront: monthly billing for the same VPS costs about as much as Vercel (section 3).
- **The saving is modest.** It's worth it only if upkeep stays at about an hour a month (section F).

**Do now, whatever you decide (₹0):**
1. **The free Atlas plan has no backups.** Add a nightly encrypted copy (section 19).
2. Read the Vercel invoice. Pro is $20 a month for one seat, and each extra paid seat adds $20.
3. Finish the open items from the December performance audit (section 17). They help on any host.

---

## B. What the code needs from a host (read-only audit)

Checked in this repository on 12 December 2026.

| Area | What's there | Evidence |
|---|---|---|
| Framework | Next.js `^16.3.4`, App Router only, server actions, 19 route handlers, no middleware/proxy | `package.json`, `src/app/**`, no `src/proxy.ts` |
| Rendering | Every shop page is dynamic: the layout reads cookies and headers. No ISR, no `use cache` | `docs/performance/PERFORMANCE_AUDIT.md` §2 |
| Database | Mongoose 9 on driver 7.5; one client shared with better-auth; `maxPoolSize: 5`, idle timeouts tuned for Vercel | `src/lib/db/connect.ts:133-140` |
| Transactions / change streams | **None** (0 uses of `startSession` / `withTransaction` / `.watch`) | grep |
| Atlas Search | Only when `ATLAS_SEARCH_ENABLED=true`; otherwise the built-in search answers | `src/lib/catalog/queries.ts:206-230` |
| Server cache | In-memory `shared()` cache per server copy: shelf 60 s (stale up to 5 min), stock 5 s / 30 s | `src/lib/db/shop-cache.ts` |
| Scheduled jobs | 27 Vercel crons: 3 daily, plus `stock-report-00…23` hourly; the route checks `Authorization: Bearer $CRON_SECRET` | `vercel.json`, `src/app/api/cron/[job]/route.ts:26` |
| Bill PDFs | Real Chromium (`@sparticuz/chromium` + `playwright-core`) | `src/lib/documents/pdf.ts`, `next.config.ts` |
| Vercel-only calls | `waitUntil` and `attachDatabasePool` from `@vercel/functions`; `VERCEL_DEPLOYMENT_ID`, `VERCEL_REGION` | `shop-cache.ts:1`, `connect.ts:1,19`, `perf.ts:147` |
| Photos | Uploads go to Cloudinary when its 3 keys are set, else to local disk `.local/uploads`, served by `/api/evidence/[id]` | `src/lib/evidence/service.ts:105-143` |
| Photo resizing | Custom `next/image` loader: Cloudinary `f_auto,q_auto,w_N`; Unsplash/Pexels by URL; own uploads served whole. **Vercel image optimisation is not used** | `src/lib/image-loader.ts`, `next.config.ts:10` |
| Upload limit | Server actions 4 MB (Vercel's cap is 4.5 MB); photos are shrunk in the browser first | `next.config.ts` |
| Rate limits | Stored in MongoDB; keyed on the **first** `x-forwarded-for` address | `src/lib/auth/actions.ts:172`, `src/app/api/catalog/suggestions/route.ts:12` |
| Webhooks | Razorpay webhook/verify (online payment is off unless `ONLINE_PAYMENTS=on`) | `src/app/api/payments/razorpay/*` |
| WebSockets / background workers | None | — |
| Privacy policy | Names Vercel, MongoDB Atlas, Cloudinary and Hostinger as processors | `src/lib/legal/privacy.ts:86-94` |
| Docker | None yet | — |

**Region check:** the site already runs in **Mumbai** (`vercel.json` pins `bom1`, and live responses carry `x-vercel-id: bom1::…`), next to Atlas in AWS Mumbai (ap-south-1). The brief's worry about "Vercel in the USA" doesn't apply.

---

## C. Hostinger: what each option really offers

### Managed web, cloud and Node.js hosting

| | Premium | Business ("Unlimited") | Cloud Startup |
|---|---|---|---|
| Intro price | ₹139–149/mo | ₹199–249/mo (Hostinger's own page shows ₹249) | ₹599/mo |
| Renewal (review sites) | ₹449/mo | ₹649/mo | ₹1,599/mo |
| Node.js apps | Hostinger's limits page lists it; review sites disagree | yes, about 5 apps (review site) | yes, about 10 apps (review site) |
| Process/thread cap (NPROC) | 80 | 120 | not listed by that name (Hostinger's page lists 200–800 for its "Pro" tiers) |

- **Term:** intro prices need a long prepaid term (usually 48 months).
- **Not found:** 12-month and monthly-billing prices in rupees, and inode limits, couldn't be verified; check them in the cart.

**From Hostinger's own limits page (updated late November 2026):**
- each request is stopped after **120 seconds**;
- **no incoming WebSockets**;
- **no always-running background workers** (use their cron jobs instead);
- the process cap counts **every process and thread on the account**, and when it's hit the site answers **503**. One Next.js app uses "about 10–11 threads", and `domain.tld` and `www.domain.tld` each run their own copy (page dated 8 December 2026);
- apps can't listen on their own ports or run Docker, Redis or Python services. The page says nothing about headless browsers;
- deploys come from GitHub or an upload, and Hostinger detects Next.js and runs its standalone server;
- Node 18, 20, 22 and 24 are supported;
- Hostinger publishes a guide for fixing Next.js 16 build errors on its platform.

**Not verified:** whether a deploy replaces the app folder, and with it any uploaded files. Assume it does, and never keep files there.

**Next.js support:** App Router, server actions, server-side rendering, route handlers, streaming, cookies, Mongoose and outgoing connections all work in principle, because it runs a normal Node server.

**What might break for us (untested):**
1. **Bill PDFs.**
   - Off Vercel, `src/lib/documents/pdf.ts:41` launches Playwright's Chromium, which normally needs system libraries that are installed as root.
   - The bundled `@sparticuz/chromium` (what Vercel uses) carries its own libraries and might run, but nobody has tried it on Hostinger.
   - Chromium runs as several processes with their threads, all counted against the cap. How many it uses hasn't been measured.
2. **No root access**, so no firewall rules or system packages of our own.
3. **No MongoDB** can run there.

**Verdict:** risky for the live shop, but **not proven unworkable**. The process cap is documented. Whether bill PDFs run, and how close the shop gets to the cap, needs a trial (section O) or a thread count in a Linux container.

### VPS (KVM): full root access, Docker, your own firewall

| Plan | vCPU / RAM / NVMe disk | Intro (24-month prepay) | Renewal | Upfront incl. GST | Monthly equivalent incl. GST |
|---|---|---:|---:|---:|---:|
| KVM 1 | 1 / 4 GB / 50 GB | ₹599 | ₹999 | ₹16,964 | ₹707 (renews ≈ ₹1,179) |
| **KVM 2** | 2 / 8 GB / 100 GB | **₹779** | ₹1,199 | **₹22,061** | **₹920** (renews ≈ ₹1,415) |
| KVM 4 | 4 / 16 GB / 200 GB | ₹1,099 | ₹2,399 | ₹31,124 | ₹1,297 (renews ≈ ₹2,831) |

- **Monthly billing is not cheap.** One review site lists KVM 1 on monthly billing at $7.99 for the first month, then **$19.49 a month** (≈ ₹2,070 with GST). That's the same as Vercel. **The saving exists only with a 2-year (or longer) prepayment.**
- **CPU:** you get the full vCPUs while you have "CPU credits". Long stretches at high CPU use them up, and the server is then held to **about 5–20%**, depending on plan. Hostinger sends no alert, so we need our own monitoring. The shop sits far below this; a big sale is the time to watch it.
- **Backups:** a free **weekly** backup (two kept); daily backups are a paid add-on; one manual snapshot at a time. Backups are **not encrypted at rest**. They are not enough on their own (section 19).
- **Location:** Hostinger lists India as a VPS location, and its blog and Agency-plan docs name Mumbai. It's chosen at setup, and moving later means reinstalling. **Confirm the city during setup.**
- **"Managed apps":** these are one-click Docker templates on the VPS, not a managed database service. The MongoDB template is **version 4.4, which stopped getting security fixes in February 2024**. Install MongoDB 8 ourselves instead.
- **Hostinger CDN:** sold with the web and cloud plans; use Cloudflare's free plan in front of a VPS instead (section 18).
- **Refunds:** 30-day money-back on hosting. Domains and some add-ons are excluded; read the policy at checkout.

**Which size?**
- **KVM 1** runs the website alone if the site is built on GitHub, not on the server.
- **KVM 2** also fits a staging copy, n8n and, later, the database (section 14). The difference is about ₹210 a month in the first term, so **KVM 2**.

---

## D. Vercel: is ₹2,000 a month necessary?

- **Price:** Pro is **$20 a month, including $20 of usage and one paid seat**. Each extra paid seat is $20, and read-only viewer seats are free.
- **No free option:** the Hobby plan is **"restricted to non-commercial personal use only"**, and all commercial use needs Pro (Vercel's fair-use guidelines and terms). Hobby is not an option for the shop.
- **What can be trimmed:** only extra paid seats, if the invoice shows any. Image optimisation isn't used (custom loader), and the region is already Mumbai. **On Vercel, ₹2,000 is the floor.**
- **Client projects:** further projects can sit in the same Pro team without a second subscription, only adding usage.

---

## E. Hosting comparison (all providers)

| Provider | Cheapest production-ready setup | ₹/month incl. GST | Near Maharashtra? | Next.js + MongoDB | Verdict |
|---|---|---:|---|---|---|
| **Vercel Pro** (today) | Pro, 1 seat | 2,000 | Mumbai | Native | Best managed experience; the cost floor is ₹2,000 |
| **Hostinger VPS KVM 2** | 24-month prepay | 920 → 1,415 | India (Mumbai per blog) | Full control | **Recommended** |
| Hostinger Business (managed Node.js) | 48-month prepay | 294 → 766 | India | PDFs untested; documented process cap | Risky; test before relying on it |
| DigitalOcean | 2 GB droplet, Bangalore, monthly billing | ≈ 1,275 | Bangalore | Full control | Good if you won't prepay; costs more |
| AWS Lightsail | 2 GB, Mumbai | ≈ 1,100–1,300 | Mumbai | Full control | Similar to DigitalOcean |
| AWS EC2 | t4g.small + disk + traffic out at ≈$0.11/GB | ≈ 1,800+ | Mumbai | Full control | More expensive and more setup |
| Oracle Cloud Always Free | up to 4 Arm CPUs / 24 GB | 0 | Mumbai/Hyderabad if chosen at sign-up | Full control (Arm) | Free, but capacity often runs out and idle accounts can be closed: too risky for the live shop; fine for staging |
| Railway | Hobby $5 / Pro $20 + usage | ≈ 530–2,100+ | Singapore | Works | No saving; ≈ 60 ms further from the database |
| Render | Starter $7 per service | ≈ 750+ | Singapore | Works | 512 MB is too small; no India region |
| Google Cloud Run | Mumbai | depends on use | Mumbai | Works | Either sleeps (cold starts) or an always-on copy costs about as much as Vercel |
| Fly.io | Mumbai (`bom`) | depends on use | Mumbai | Works | Announced a region consolidation on 10 Dec 2026 (details unknown); India routing complaints |
| Netlify | Pro $20 / credit plans | ≈ 2,100 | — | Works via adapter | No saving over Vercel |
| Hetzner | very cheap | — | No India region | Full control | Too far away |
| Cloudflare Workers + OpenNext | $5 paid plan | ≈ 530 | Mumbai | **Tried 9 Dec 2026:** half the requests failed on the free plan (CPU limit), and pages took 0.8–3.9 s against Vercel's 0.4–0.8 s | Not worth the rework |
| Coolify (on any VPS) | free software | 0 | — | Deploy screen | Optional; uses 0.5–1 GB RAM |

---

## F. Money

### By architecture (₹, including 18% GST; Atlas and Cloudinary on free plans unless stated)

| # | Architecture | Upfront | Monthly equivalent | Year 1 | 2 years | 4 years* | After renewal /mo |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | Current (Vercel + Atlas + Cloudinary) | 0 | 2,000 | 24,000 | 48,000 | 96,000 | 2,000 |
| 7 | Optimised Vercel | 0 | 2,000 | 24,000 | 48,000 | 96,000 | 2,000 |
| 2 | Hostinger managed + Atlas + Cloudinary | 14,103 (48 mo) | 294 | 3,526 | 7,052 | 14,103 | 766 |
| 3 | Hostinger managed + Atlas + R2 | 14,103 | 294 | 3,526 | 7,052 | 14,103 | 766 |
| 4 | All on Hostinger managed (MySQL rewrite) | 14,103 **+ rewrite ₹1–2 lakh** | 294 | — | — | — | 766 |
| 5 | All-in-one VPS (KVM 2) | 22,061 (24 mo) | 920 | 11,031 | 22,061 | ≈ 56,000 | 1,415 |
| **6** | **Hybrid VPS (KVM 2) + Atlas + Cloudinary** | **22,061** | **920** | **11,031** | **22,061** | **≈ 56,000** | **1,415** |
| 6b | Hybrid on KVM 1 | 16,964 | 707 | 8,482 | 16,964 | ≈ 45,300 | 1,179 |
| 8 | DigitalOcean Bangalore 2 GB + Atlas | 0 (monthly) | ≈ 1,275 | 15,300 | 30,600 | 61,200 | 1,275 |

\* Four years = the first 2-year term, then a second 2-year term at the renewal price. A 48-month VPS term may be cheaper; it wasn't verified.

**Previous research checked:** its arithmetic is right (₹199 × 48 × 1.18 = ₹11,271; KVM 2 ₹919 a month and ₹11,031 a year; renewal ₹1,415). What it left out:
- the managed plan caps processes and threads, and bill PDFs on it are untested;
- the time to move and to look after a server;
- the fact that monthly-billed VPS prices are about Vercel's.

### Upkeep time decides whether a VPS pays

The developer's time is valued at **₹500 an hour** (the brief's assumption). One-time move: hybrid about 2–3 days (≈ ₹8,000–12,000); all-in-one about 1 more day.

| Scenario (hybrid, KVM 2) | Upkeep | Saving a month, first term | Saving a month, after renewal | Move pays back in |
|---|---|---:|---:|---|
| Optimistic | 0.5 h/mo | ₹830 | ₹335 | about 12 months |
| Realistic | 1 h/mo | ₹580 | ₹85 | about 17 months |
| Conservative | 3 h/mo | −₹420 | −₹915 | never |

- **Break-even upkeep** is about **2.2 hours a month** in the first term and about 1.2 hours after renewal. Above that, Vercel is cheaper.
- **Keeping upkeep near 1 hour** means automatic security updates, automatic HTTPS certificates, automated and *checked* backups, and an uptime alert. All of that is set up once.
- **If the free database runs out**, compare against Vercel + Atlas Flex (₹2,850–5,200 a month) instead. All-in-one on a VPS then saves **₹1,400–3,800 a month** even after 2 hours of upkeep. That's the point to move the database.

### Downtime

Illustration only; replace with the shop's real figures:
- 30 orders a day × ₹400 × 20% margin ≈ ₹2,400 profit a day, so a 4-hour outage costs about ₹400 plus goodwill.
- Losing the database costs far more than any hosting saving, which is why backups come first (section 19).

### Photos and database as the shop grows

| Scenario | Cloudinary free (25 credits/mo) | Atlas free (512 MB, 100 ops/s, 10 GB/week out) |
|---|---|---|
| Today: 650 products, a few thousand visits | fits | fits (transfer after compression unchecked) |
| About 20–30k visits a month | photo delivery reaches the free limit; move to R2 (₹0) | about 20–25 signed-in shoppers at once is the ceiling: Flex ₹850–3,200, or the database on the VPS for ₹0 |
| 5,000–10,000 products | storage 10–20 GB: R2 at ≈$0.015/GB beyond 10 GB (≈ ₹20–30 a month) | storage likely past 512 MB: Flex or VPS |

---

## G. Speed

### Measured

- **Live site, 8 Dec 2026:** 217 guest page loads, **median 0.32 s**, none over 1.5 s except one with no reply.
- **Cold start, 12 Nov 2026:** first byte **3.57 s** after 10 quiet minutes, 0.3 s otherwise.
- **Earlier 7–16 s stalls** (database connections and Atlas transfer): fixed in `3e61ae9`, live since 8 December.
- **Cloudflare Workers trial, 9 Dec 2026:** about half the requests failed; the rest took 0.8–3.9 s.
- **Load tests, 24 Oct 2026:**
  - guests: fine up to 200 at once, slow at 500;
  - at 1,000 the site **failed for 5 minutes** when Atlas's 500-connection cap was hit;
  - a signed-in page makes about 13 database calls.
- **Page weight:** `/catalog` sends 231 KB of JavaScript (compressed); one 45 KB stylesheet on every page; the catalogue file is 87 KB compressed.

### Where the app and database sit

All estimates. The round-trip figures are typical published distances, not measured here.

| Setup | One database round trip | Effect on a signed-in page |
|---|---|---|
| 1. Vercel USA + Atlas Mumbai | 200–250 ms | +0.6–1.2 s (3–5 waits in a row). **Not our case** |
| **2. Vercel Mumbai + Atlas Mumbai (today)** | ≈ 1–2 ms | negligible |
| 3. Hostinger India + Atlas Mumbai | ≈ 1–5 ms if the VPS is in Mumbai (**measure in the trial**) | negligible |
| 4. Hostinger India + MongoDB on the same server | < 0.5 ms | negligible |
| 5. Railway Singapore + Atlas Mumbai | ≈ 55–70 ms | +0.2–0.35 s |
| 6. DigitalOcean Bangalore + Atlas Mumbai | ≈ 15–25 ms | +50–125 ms |

**Why the distance multiplies:** each database call that waits for the one before it pays the round trip again. The layout runs its reads side by side (`Promise.all`), so a page waits in a row about 3–5 times, not 13 (sign-in → user → basket → page data).

**So, for shoppers in Maharashtra:**
- normal pages are **the same speed** on Vercel Mumbai and a Mumbai VPS;
- a VPS **removes the 3.5 s first load after a quiet spell**, and on a small local shop that quiet spell is common, especially at night and early morning;
- Vercel's CDN serves scripts and CSS from nearby; on a VPS, Cloudflare's free CDN does the same;
- slow phone networks are helped far more by sending less (section 17) than by the choice of host.

### Database connections

- **Vercel today:** each server copy keeps its own pool of up to 5 connections and its own in-memory cache (`connect.ts:133`). It is not one connection per request: that's already fixed (`docs/performance/OPTIMIZATION_CHECKLIST.md`).
- **VPS:** one long-running process with one pool (raise it to about 10–20) and **one** cache. Atlas's 500-connection cap can no longer be reached, and the catalogue is re-read by one server instead of many. At most about 176 KB a minute, ≈ 1.8 GB a week (estimate), well under the free plan's 10 GB.

---

## H. Photos (sections 10 and 11)

### What the pages actually show

From the `sizes=` attributes in `src/components/*`, on a typical 412-px phone at 2.6× pixel density:

| Where | Size on screen | Pixels needed |
|---|---|---|
| Thumbnails (basket, order again, gallery strip) | 48–120 px | ≈ 320 |
| Product cards | 45% of the screen (220 px on desktop) | ≈ 480–640 |
| Product page | full width (half on desktop) | ≈ 1,080–1,290 (so 1280) |
| Zoom viewer | 150% width | ≈ 1,600 |

**Variants to make, if we self-host:** 320, 640, 1280 and 1600 px wide (now set in `next.config.ts`), in WebP. AVIF isn't worth the extra encoding time at this size. The brief's 150/400/1,000 px are too small for today's phones.

**Same fix on any host:** `next/image` currently lists 16 widths per photo in the HTML (audit F8: about 200 KB of the 359 KB `/catalog` HTML). Trimming `images.deviceSizes` and `imageSizes` in `next.config.ts` to these four cuts that.

### Storage

Estimate: about 300 KB per original (already shrunk in the browser) plus about 370 KB for the four WebP variants ≈ **670 KB per photo**.

| Products (3 photos each) | Photos | Storage | Plus one off-site backup copy |
|---|---:|---:|---:|
| 650 | 1,950 | ≈ 1.3 GB | ≈ 2.6 GB |
| 1,000 | 3,000 | ≈ 2.0 GB | ≈ 4.0 GB |
| 5,000 | 15,000 | ≈ 10 GB | ≈ 20 GB |
| 10,000 | 30,000 | ≈ 20 GB | ≈ 40 GB |

**Delivery** (a different thing from storage): about 0.8 MB of photos per visit (about 20 cards at 35 KB plus one product photo at 100 KB, before the browser cache):

| Visits a month | 3,000 | 10,000 | 30,000 | 100,000 |
|---|---:|---:|---:|---:|
| Photo traffic | ≈ 2.4 GB | ≈ 8 GB | ≈ 24 GB | ≈ 80 GB |

**Resizing cost:** making four sizes of an already-shrunk photo with Sharp takes about 0.1–0.3 s of one CPU and 100–300 MB of memory for a moment (estimate). At tens of uploads a day, it doesn't matter.

### Options

| Option | Free | Beyond free | Resizing | Effort | Verdict |
|---|---|---|---|---|---|
| **Cloudinary (today)** | 25 credits/mo (1 credit = 1 GB stored, or 1 GB delivered, or 1,000 resizes); **74% used in the last 30 days** | paid plans cost far more | built in | none | Keep, but **trim image widths now**; move if it still nears 25 |
| VPS disk + Sharp + Cloudflare CDN | 100 GB disk | — | Sharp at upload | ≈ 1 day | Fine; photos share the server's fate, so they must be backed up |
| **Cloudflare R2 + Sharp + custom domain** | 10 GB, 1M writes, 10M reads a month, **no traffic charges** | $0.015/GB-month | Sharp at upload | ≈ 1–2 days | **Next step when Cloudinary runs out**; survives a VPS failure |
| Cloudflare Images | 5,000 unique resizes/mo (Free) | $0.50 per 1,000 resizes; storage needs a paid plan | built in | ≈ 1 day | Unnecessary if Sharp makes the sizes |
| AWS S3 Mumbai | none | ≈ $0.025/GB plus ≈ $0.11/GB delivered | none | ≈ 1–2 days | Delivery charges; no |
| Backblaze B2, Bunny, DigitalOcean Spaces, ImageKit, Supabase Storage | small free tiers or $5 minimums | — | some | ≈ 1–2 days | No advantage over R2 for us (not re-priced today) |
| MinIO on the VPS | — | — | none | more upkeep | Unnecessary |

### Measured (Cloudinary dashboard, last 30 days, screenshot 12 December 2026)

Cloud `tqtz6tzq`, the one in the local `.env`. Production most likely uses the same one; Vercel's settings weren't checked.

| | Used | Credits |
|---|---:|---:|
| **Total** | | **18.56 of 25 (74%)**: Cloudinary shows "You're close to your limit" |
| Transformations (resizes) | 12,420 | 12.65 (68%) |
| Delivery (bandwidth) | 4.76 GB | 4.78 (26%) |
| Storage | 1.13 GB | 1.13 (6%) |
| Image impressions | 112,710 | ≈ 42 KB delivered each |
| Images and videos stored | 17,100 | |

**My estimate above was wrong about which limit comes first.** It's **resizes**, not delivery. Each photo is resized into every width `next/image` lists: no `deviceSizes`/`imageSizes` are set in `next.config.ts`, so it uses Next's defaults, about 16 widths (audit F8). With `f_auto`, each format a browser asks for can count again. That multiplies quickly across about 2,000 photos.

**What this means:**
- **Free fix, no move needed:** set `images.deviceSizes` and `imageSizes` in `next.config.ts` to the four widths in the table above (**done 12 Dec 2026**: 320, 640, 1280, 1600). Fewer widths means fewer new resizes each month, and lighter HTML too. Watch the transformations line on the dashboard for a month afterwards; expect a clear drop (estimate, not measured).
- **If credits still approach 25:** make the four sizes once at upload with Sharp and store them in R2. Resizes then cost nothing, and delivery is free on R2. This is the step that removes the limit for good.
- **Not yet checked:** what Cloudinary's free plan does at 100% (block new resizes, or delivery too?). Check before it gets there.

Keep the old Cloudinary photos until every product has been copied and checked.

---

## I. Database (sections 12 and 13)

| Option | Cost/month | Change to the app | High availability | Backups | Verdict |
|---|---:|---|---|---|---|
| **Atlas M0 (today)** | 0 | — | 3 copies (shared) | **none** | Keep for now; **add our own backups** |
| Atlas Flex | $8–30 (≈ ₹850–3,200) | none | 3 copies | yes | The easy step when M0 runs out |
| Atlas M10 | ≈ $57 (≈ ₹6,050) | none | 3 copies | yes | Too expensive for this shop |
| MongoDB 8 on the VPS | 0 | connection string only | **none**: one machine | ours (section 19) | Do it when M0 runs out, instead of paying for Flex |
| Hostinger MongoDB template | 0 | — | none | none | **No**: version 4.4, no security fixes since 2024 |
| MySQL (included with Hostinger) | 0 | rewrite of 52 models, search, sign-in adapter, every query: **weeks to months**, ≈ ₹1–2 lakh of time | none | Hostinger's | **No**: saves nothing over MongoDB on the VPS |
| PocketBase | 0 | full rewrite | none | own | **No**: suits new projects |
| Supabase / Neon PostgreSQL | free tiers, then about $19–25 | full rewrite | managed | yes | No |
| DigitalOcean Managed MongoDB | from about $15 (not re-verified) | none | yes | yes | Costs more than Atlas Flex |

### MongoDB on the VPS, when the time comes

- **It works as a single server.** The app uses no transactions and no change streams.
- **Optional single-node replica set:** setting one up (`--replSet rs0`, connection string `…?replicaSet=rs0`) only helps if those features are added later. It is still **one machine, so no failover**: if the VPS stops, the database stops.
- **Memory:** cap MongoDB's cache at about 1.5 GB. The data is under 512 MB.
- **Network:** bind it to the server or Docker network only, never a public port, with a password per app user.
- **Moving:** `mongodump --uri <Atlas>` then `mongorestore` into the VPS, at about 2 a.m. with the shop briefly paused (about 10–15 minutes). Check the record counts in every collection, then switch `MONGODB_URI` from `mongodb+srv://…mongodb.net/…` to `mongodb://appuser:…@mongo:27017/agarwal?authSource=admin`.
- **What we lose from Atlas:** Atlas Search (the built-in search already covers it), Atlas's monitoring charts and three-copy safety. Replace them with our own backups and a monitor.

**Growth estimate:** product, order and customer records are small, about 1–5 KB each. Audit logs and notifications grow fastest, and `src/lib/retention.ts` already deletes the old ones. Thousands of orders a month would take years to fill 512 MB. The more likely first limit is **100 operations a second** at busy moments. **Measure the real size** in Atlas → Collections before deciding.

---

## J. Section 14: everything on one VPS (KVM 2: 2 vCPU, 8 GB, 100 GB)

Estimated memory use per part, with typical figures for these programs (not measured on this app):

| Part | Memory | Notes |
|---|---:|---|
| Linux, Docker, Caddy | ≈ 0.5 GB | |
| Next.js server | 0.4–0.8 GB | |
| Chromium during a bill PDF | 0.3–0.5 GB, briefly | |
| MongoDB (if moved) | ≈ 2 GB | 1.5 GB cache cap |
| Building the site on the server | 2–4 GB at peak | Build on GitHub instead (free minutes) and ship the image |
| Staging copy | 0.4–0.8 GB | |
| n8n | 0.3–0.5 GB | |
| Redis | — | not needed: the in-memory cache already does this job |
| **Total without building on the server** | **≈ 4–5.5 GB of 8 GB** | room to spare |

- **CPU:** earlier single-server load tests handled about 75–160 page views a second. A typical day is far below that. A sale might use CPU credits, so watch the CPU-steal figure.
- **When to change size:**
  - **KVM 1** is enough for the website alone, built on GitHub;
  - **KVM 2** fits the shop, its database, staging and n8n;
  - **KVM 4** is for sustained heavy CPU (big sales every week, many n8n jobs) or when memory stays above 75%.
- **Client projects on the shop's server: no.** One client's security hole, runaway job or traffic spike would take the shop down or expose customer data. Put client work on a separate small VPS (or the existing Vercel team), never beside the shop's database.

---

## K. The eight architectures

```
1 / 7  Today, optimised Vercel
Phone ─► Vercel CDN + Next.js (Mumbai) ─► Atlas M0 (Mumbai)
                                    └──► Cloudinary (photos)

2 / 3  Hostinger managed hosting
Phone ─► Hostinger shared Node.js ─► Atlas M0
                                └──► Cloudinary (2) or R2 (3)

4  Everything on Hostinger managed hosting
Phone ─► Hostinger shared Node.js ─► Hostinger MySQL (rewrite)

5  All-in-one VPS
Phone ─► Cloudflare (free) ─► VPS [Caddy ─► Next.js ─► MongoDB 8, photos]
                                         └─ nightly encrypted backup ─► R2

6  Hybrid VPS  (RECOMMENDED NOW)
Phone ─► Cloudflare (free, optional) ─► VPS [Caddy ─► Next.js]
                                            ├─► Atlas M0 (only the VPS's IP allowed)
                                            └─► Cloudinary
          GitHub Actions: nightly encrypted Atlas backup ─► R2

8  Another provider
Phone ─► DigitalOcean Bangalore droplet [Caddy ─► Next.js] ─► Atlas, Cloudinary

Later, when the shop grows
Phone ─► Cloudflare ─► VPS (app) ─► VPS or Atlas Flex (database) ─► R2 photos
                   └─ second VPS or Vercel kept as a standby
```

| # | Effort to move | Upkeep | Biggest risk | Backup and recovery | Choose when | Avoid when |
|---|---|---|---|---|---|---|
| 1 | none | none | cost; free database's ceiling and no backups | add our own nightly backup | no time for a server | money is tight |
| 7 | 1–3 days of performance work | none | same as 1 | same | you value no upkeep over ₹13k a year | — |
| 2 | 2–3 days + moving PDFs elsewhere | low | 503s at the process cap; PDFs untested | Atlas + ours | only if a trial shows PDFs work and threads stay well under 120 | you can't trial it first |
| 3 | as 2 + 1–2 days | low | as 2 | as 2 | never | — |
| 4 | weeks to months | low | bugs from the rewrite | Hostinger | never | — |
| 5 | 3–4 days | medium | one machine holds everything | ours, to R2; recovery 1–3 h | Atlas free has run out | before backups are proven |
| **6** | **2–3 days** | **low–medium** | the app server is one machine | data on Atlas + ours; app rebuilt in < 1 h | **now, after a trial** | you won't prepay 2 years |
| 8 | 2–3 days | low–medium | costs more | as 6 | you want monthly billing | — |

### Weighted scores (out of 100)

The brief's weights are used, with one change: **"Cost" counts total cost of ownership**, including the one-time engineering cost of moving (₹500 an hour). Without that, a rewrite that costs ₹1–2 lakh would score as "cheap". The scores are my judgement from the evidence above, not measurements.

| # | Cost 25% | Performance 25% | Reliability 20% | Upkeep 15% | Scalability 10% | Migration 5% | **Score** |
|---|---:|---:|---:|---:|---:|---:|---:|
| **6 Hybrid VPS** | 7 | 8 | 7 | 7 | 6 | 7 | **72** |
| 7 Optimised Vercel | 3 | 8 | 8 | 9 | 6 | 10 | 68 |
| 5 All-in-one VPS | 8 | 9 | 5 | 4 | 7 | 5 | 68 |
| 1 Current | 3 | 7 | 8 | 10 | 6 | 10 | 67 |
| 8 DigitalOcean + Atlas | 5 | 7 | 7 | 7 | 6 | 7 | 64 |
| 2 Hostinger managed | 8 | 5 | 3 | 8 | 3 | 6 | 57 |
| 3 Managed + R2 | 8 | 5 | 3 | 7 | 3 | 4 | 54 |
| 4 Managed + MySQL | 3 | 5 | 3 | 6 | 3 | 1 | 39 |

**The top four sit within 5 points of each other.** That's the honest result: no option is dramatically better. The hybrid wins narrowly by saving money without putting the data at risk.

---

## L. Section 17: speed work that helps on any host

**The December audit already covers this**, with file-level evidence: `docs/performance/PERFORMANCE_AUDIT.md` and `OPTIMIZATION_CHECKLIST.md`.

**Already done:**
- one reused database client and pool;
- finite timeouts;
- data compression to Atlas;
- stock re-reads off the page's critical path;
- N+1 queries batched;
- catalogue file with ETag/304 and a CDN cache;
- lazy-loaded Google Analytics;
- no Vercel image optimisation;
- per-user cache keys.

**Still open, in order of value:**
1. Trim `next/image` widths (audit F8): smaller HTML on every page. **One line in `next.config.ts`.**
2. Split the 45 KB stylesheet so shop pages don't load staff styles (F9), and find what dominates the 231 KB of JavaScript on `/catalog` (F10).
3. Re-read the shelf only when it changes, and read stock as changes only (checklist "Database queries"). This cuts Atlas transfer on any host.
4. Clear only the affected part of the cache on a write, not all of it (F4).
5. Keep low-stakes rate limits in memory instead of writing to Atlas on each call (F6).
6. Add order indexes after running `explain` (F7), and read only the needed fields for the dashboard's orders.

**The brief's cache table, checked against the app:**
- The **in-memory** times already match: shelf 1 minute, stock 5–30 s.
- **Checkout re-checks** price, stock, offers and delivery on the server; a test proves a stale count can't sell the last unit twice (`9d06965`).
- **Private data** is never put in a shared cache.
- **Don't add page caching at the CDN**: every page shows the visitor's basket and name.

---

## M. Section 18: Cloudflare free plan (only with a VPS)

- **What it gives free:**
  - a CDN for static files;
  - DDoS protection and the Free Managed Ruleset;
  - **one** rate-limiting rule;
  - Brotli, HTTP/2 and HTTP/3;
  - automatic HTTPS.
- **The cost of using it:** the domain's nameservers must move from Hostinger to Cloudflare, and the **mail records (MX, SPF, the three DKIM records and DMARC) must be copied across first**, or the shop's email lands in spam.
- **Not with Vercel:** Vercel already has a CDN, and putting Cloudflare in front of Vercel stacks two CDNs. Use Cloudflare only in front of a VPS.
- **Hostinger CDN:** not needed alongside Cloudflare.

**Cache rules for this app.** Cloudflare doesn't cache HTML by default, which is what we want: never add a "cache everything" rule.

| Path | Rule |
|---|---|
| `/_next/static/*` | Cache, respect the origin's headers (files never change) |
| `/api/catalog/all` | Make it eligible for cache, respect the origin's `s-maxage=30` and ETag |
| Product photos (`/api/evidence/*` with product purpose, or an `images.` subdomain) | Cache, respect the origin's headers |
| `/account*`, `/cart*`, `/checkout*`, `/admin*`, `/staff*`, `/super-admin*`, `/delivery*`, `/family*`, `/lists*`, `/login`, `/signup`, `/auth*`, `/api/*` (others) | Bypass (the default for HTML and API already does this; add an explicit bypass rule as a safety net) |
| The one free rate-limit rule | Login and sign-up actions (`POST /login`, `/signup`) |

**Must fix if Cloudflare or Caddy sits in front:**
- Rate limits read the **first** `x-forwarded-for` address (`src/lib/auth/actions.ts:172`). Vercel sets that header itself; on a VPS a visitor could fake it and dodge the login limits.
- Caddy must trust only Cloudflare's address ranges (`trusted_proxies`).
- The code should read `CF-Connecting-IP`, or the last trusted address.

---

## N. Section 19: security and backups

**VPS security:**
- SSH keys only, no root login, password login off;
- firewall open on 22/80/443 only, with 22 limited to known addresses if possible;
- automatic security updates; fail2ban;
- MongoDB never on a public port;
- secrets in a root-only `.env` file, never in git;
- Docker containers run as non-root users;
- Atlas network access limited to the VPS's IP (an improvement on today);
- Caddy for automatic HTTPS;
- weekly `npm audit` / Dependabot;
- a free uptime monitor with phone alerts;
- staff pages stay behind sign-in and roles, as they are now.

**Indian law:** the DPDP Act 2023 asks for reasonable security safeguards and for breaches to be reported. Check the current Rules' timeline with your adviser.

**Privacy policy:** when the host changes, `src/lib/legal/privacy.ts:87` must name the new host instead of Vercel, because the shop's policy only lists services that are live.

### Backups: an independent copy, not only Hostinger's weekly one

| What | How often | Where | Kept | Cost |
|---|---|---|---|---|
| Database (`mongodump`, compressed, encrypted with `age`) | nightly (every 6 h once busier) | Cloudflare R2, a separate company from Hostinger and Atlas | 14 daily, 8 weekly, 6 monthly | ₹0 (≈ 50–100 MB each, estimate) |
| Photos (if on the VPS) | nightly copy of changed files only | R2 | latest + 30 days of deletions | ₹0 up to 10 GB |
| Server set-up (Dockerfile, compose, Caddyfile, crontab) | every change | git | always | ₹0 |
| Whole server | weekly | Hostinger | 2 | included |
| **Restore test** | monthly | onto a scratch database | — | about 15 minutes |

**How much could be lost (RPO) and how long it takes to come back (RTO):**
- **Hybrid:** up to 24 h of data at worst, but realistically none, because Atlas still holds the live data. Site back in **under 1 hour**: redeploy from GitHub to a new VPS.
- **All-in-one:** **up to 24 h** of data (6 h if dumped every 6 h). Back in **1–3 hours**: new VPS, restore the dump and photos.

**Can start today on Vercel:** a scheduled GitHub Actions job (free minutes) runs `mongodump` against Atlas and uploads the encrypted copy to R2. It needs an R2 bucket, and Atlas must accept GitHub's runners (Atlas is open to any address while on Vercel).

---

## O. Section 20: test plan before buying anything for real

1. **Staging at `staging.agarwalonline.in`**
   - Protected by a password (Caddy basic auth) and kept out of search engines with `X-Robots-Tag: noindex` and a `robots.txt` that disallows everything.
   - A **copy** of the data on a separate database, never the live Atlas. Checkout tests make real-looking orders.
   - Crons and emails **off** on staging.
2. **Use Hostinger's 30-day refund window as the trial period**, or rent a monthly DigitalOcean/Lightsail box in Mumbai for the test.
3. **What to measure, against the live site, at the same time of day:**
   - first-byte time cold (after 10 and 30 quiet minutes) and warm;
   - median, p95 and p99;
   - PageSpeed/Lighthouse on a mid-range phone profile (LCP, INP, CLS);
   - WebPageTest from Mumbai;
   - k6 at 5 → 10 → 25 → 50 → 100 simulated shoppers, browsing and checking out on staging;
   - CPU, memory, CPU steal and database connections on the VPS;
   - the VPS → Atlas round trip.
4. **Pages:** home, catalogue, search, product, a category page, sign-in, basket, checkout, order placed, the staff dashboard, a photo upload, a stock change and a bill PDF.
5. **Pass marks:**
   - LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1;
   - warm first byte p95 ≤ 500 ms;
   - errors < 0.1%; memory < 75%; CPU < 60–70%;
   - zero wrong or duplicate orders.
6. **No heavy load tests against the live shop** without your say-so. Earlier tests showed 1,000 shoppers knocks it over.

---

## P. Section 21: moving in phases

1. **Audit (₹0):**
   - Vercel invoice and the last 30 days of usage;
   - Atlas size per collection and the network chart;
   - Cloudinary usage;
   - Google Analytics visits and peak hours;
   - confirm the Atlas region; list the 27 jobs (done above).
2. **Speed up the current site:** the open items in section L.
3. **Staging on the VPS:**
   - KVM 2 in India, Ubuntu LTS, Docker, Caddy;
   - the site built on GitHub Actions and pulled to the server;
   - secrets set on the server;
   - noindex and a password.
4. **Connect existing services:** staging uses a copy database (Atlas allows the VPS's IP) and a separate Cloudinary folder.
5. **Benchmark** (section O). Anything missing goes on a list.
6. **Switch over at night:**
   - lower the DNS TTL to 5 minutes a day before;
   - turn on the VPS crontab and **turn off the Vercel crons in the same step**, so no job runs twice;
   - point the domain's A record at the VPS, keeping MX, SPF, DKIM and DMARC exactly as they are;
   - check: HTTPS, sign-in (`APP_ORIGIN` unchanged), checkout, a bill PDF, the scheduled jobs, emails, Google Analytics, `/.well-known/assetlinks.json` (Android app), redirects, `robots.txt` and `sitemap.xml`.
7. **Watch and keep a way back:**
   - leave Vercel deployed (crons off) for **one month**;
   - rollback = point the A record back at Vercel and switch the crons back, about 5 minutes plus DNS time;
   - cancel Vercel Pro only after a quiet month, and only once no other project uses the team.
8. **Photos (optional, later):** when Cloudinary nears its limit, Sharp + R2. Keep Cloudinary until every product has been checked.
9. **Database (optional, later):** when Atlas free runs out, `mongodump` → `mongorestore` in a short night-time pause, count-check every collection, keep Atlas read-only for a week as a fallback.

### Files that change (hybrid VPS)

| File | Change |
|---|---|
| `next.config.ts` | `output: "standalone"`; Chromium file-tracing only on Vercel; later, trimmed image widths |
| `src/lib/documents/pdf.ts` | No change: set `PDF_CHROME_PATH` (already supported, line 41) to the server's Chromium |
| `vercel.json` | Crons removed at switch-over (kept until then) |
| new `deploy/crontab` | The 27 jobs, calling `/api/cron/<job>` with `Authorization: Bearer $CRON_SECRET` |
| `src/lib/db/connect.ts` | Pool size and idle time for one long-running server; a deploy id from the git commit so indexes are still built once per deploy |
| `src/lib/auth/actions.ts`, `src/lib/assistant/actions.ts`, `src/app/api/catalog/suggestions/route.ts` | Read the client address only from a trusted proxy (one shared helper) |
| `src/lib/perf.ts` | Region label (cosmetic) |
| `src/lib/legal/privacy.ts` | Name the new host |
| new `Dockerfile`, `compose.yaml`, `deploy/Caddyfile`, `.github/workflows/deploy.yml` | Build on GitHub, run on the VPS |
| new `scripts/backup.sh`, `.github/workflows/backup.yml` | Nightly encrypted backup to R2 (useful today) |
| `docs/EXTERNAL-SERVICES.md`, `docs/ARCHITECTURE.md` | Updated set-up |
| `tests/next-config.test.ts` | Follow the config change |

**Only when leaving Cloudinary:** `src/lib/evidence/service.ts` (Sharp variants, R2 or `UPLOAD_DIR` outside the app) and `src/lib/image-loader.ts` (pick the variant).

**Only when moving the database:** `.env` on the server (`MONGODB_URI`); no code change.

**Engineering estimate:**
- hybrid: 2–3 days, then 2–4 weeks of trial;
- photos to R2: 1–2 days;
- database to the VPS: about half a day plus a night-time switch.

---

## Q. Section 22: automations and extra projects

- **Several already run as scheduled jobs on Vercel today:** low-stock emails, back-in-stock alerts, basket reminders, reservation expiry, scheduled publishing and data clean-up. Staff exports exist (`/api/staff/export/[report]`). These need **no** n8n or Redis.
- **n8n** earns its place for WhatsApp messages, Tally exports or daily sales summaries built without code. It needs an always-on server: about 0.3–0.5 GB on the VPS, ₹0 extra. **It's a reason to pick a VPS over managed hosting, not a reason to move today.**
- **Redis and background workers:** not needed at this size.
- **Client projects:** keep them off the shop's server (section J). The existing Vercel Pro team can host other projects without a second subscription.

---

## R. Final recommendations

| Goal | Choice |
|---|---|
| 1. Lowest sustainable cost | Hybrid on KVM 1 (≈ ₹707 a month on a 2-year prepay), database and photos on free plans |
| 2. Best performance | All-in-one VPS (no cold starts, database on the same machine), with the section L fixes |
| 3. Best reliability | Vercel + Atlas (+ Flex when needed) + our own backups |
| 4. Lowest upkeep | Stay on Vercel (architecture 7) |
| 5. Best cost for the speed | Hybrid VPS (KVM 2) |
| 6. Best long-term profit | Hybrid now; database onto the VPS when Atlas free runs out (that avoids the Flex bill) |
| 7. Best for future expansion | KVM 2 hybrid → all-in-one, with R2 for photos and backups; a second server only when traffic needs it |

**For Agarwal Online today:** the **hybrid VPS** (Hostinger KVM 2 in India, Atlas free, Cloudinary free, backups to R2), after a 2–4 week trial and only with a 24-month prepayment.
- It halves the hosting bill in the first term.
- It removes cold starts and tightens database access.
- It keeps every order and customer on a service that keeps three copies.
- It can grow into the all-in-one set-up exactly when that starts saving real money.

If nobody wants to own a server, even for an hour a month, staying on Vercel is a reasonable choice: it costs about ₹13,000 a year more, with no upkeep at all.

---

## S. Action plan

**Now, without spending money**
1. Nightly encrypted Atlas backup to R2 through GitHub Actions. **The free plan has none.**
2. Read the Vercel invoice (extra seats?), Atlas collection sizes and network chart, the Cloudinary usage page, and visits in Google Analytics.
3. **Trim the `next/image` widths** (one line). Cloudinary is at 74% of its free credits, and 68% of that is resizes made for those widths. Then the other open audit items (section L).

**Test before buying for real**
4. A staging copy on a VPS: Hostinger within its 30-day refund window, or a monthly Mumbai box. Run the section O plan, including the VPS → Atlas round trip and the bill PDF.

**After a successful move**
5. Cloudflare free in front, with the section M rules. Copy the mail records first.
6. Fix the client-address reading for rate limits.
7. Update the privacy policy's list of hosts.
8. Cancel Vercel Pro after one quiet month.

**Only when the business grows**
9. Database onto the VPS (when Atlas free runs out), with 6-hourly backups.
10. Photos to Sharp + R2 (when Cloudinary nears 25 credits).
11. n8n for WhatsApp, Tally or reports.
12. KVM 4 or a second server, only when the CPU or memory measurements say so.

**Unnecessary or not worth the money**
- Hostinger managed Node.js hosting for the shop, unless a trial shows bill PDFs work and threads stay well under the cap;
- rewriting to MySQL;
- PocketBase;
- Hostinger's MongoDB 4.4 template;
- Atlas M10;
- Redis;
- MinIO;
- Cloudflare Images;
- Cloudflare in front of Vercel;
- Hostinger CDN on top of Cloudflare;
- Cloudflare Workers;
- free hosts that sleep (cold starts on every quiet spell);
- client projects on the shop's server;
- buying KVM 4 now.

---

## Sources

**Hostinger**
- [Node.js limits for web and cloud plans](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
- [How to add a Node.js web app](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
- [Next.js hosting (India)](https://www.hostinger.com/in/web-apps-hosting/nextjs-hosting)
- [VPS pricing (India)](https://www.hostinger.com/in/pricing/vps-hosting)
- [Pricing (India, Hindi)](https://www.hostinger.com/in-hi/pricing)
- [Server locations](https://www.hostinger.com/support/1583267-where-are-hostinger-servers-located/)
- [India data centre (blog)](https://www.hostinger.com/blog/hostinger-newly-launched-data-center-location-in-india)
- [CPU credits on VPS](https://www.hostinger.com/support/how-cpu-credits-work-on-hostinger-vps/)
- [VPS backups](https://www.hostinger.com/support/1583232-how-to-back-up-a-vps-at-hostinger/)
- [MongoDB 4 application](https://www.hostinger.com/in/applications/mongodb-4)

**Hostinger prices (review sites)**
- [HostAdvice: Hostinger India pricing](https://hostadvice.com/hosting-company/hostinger-reviews/hostinger-india-pricing/)
- [Mohit Koli: KVM plans India 2026](https://mohitkoli.in/blog/hostinger-kvm-vps-plans-india-2026)
- [Zoutons: renewal prices December 2026](https://zoutons.com/news/hostinger-renewal-price-december-2026)
- [Zoutons: VPS price India 2026](https://zoutons.com/news/hostinger-vps-price-india-2026)

**Vercel**
- [Pro plan](https://vercel.com/docs/plans/pro-plan)
- [Pricing](https://vercel.com/docs/pricing)
- [Fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)
- [Hobby plan](https://vercel.com/docs/plans/hobby)
- [Terms](https://vercel.com/terms)

**MongoDB**
- [Atlas pricing](https://www.mongodb.com/pricing)
- [Atlas Flex costs](https://mongodb.com/docs/atlas/billing/atlas-flex-costs)
- [Free cluster limits](https://mongodb.com/docs/atlas/reference/free-shared-limitations/)

**Cloudinary**
- [Pricing](https://cloudinary.com/pricing)
- [How credits work](https://cloudinary.com/documentation/developer_onboarding_faq_credits)

**Cloudflare**
- [R2 pricing](https://developers.cloudflare.com/r2/pricing)
- [Images pricing](https://developers.cloudflare.com/images/pricing)
- [Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- [Managed rules](https://developers.cloudflare.com/waf/managed-rules/)

**Other providers**
- [Railway: pricing plans](https://docs.railway.com/pricing/plans)
- [Render: pricing](https://render.com/pricing)
- [Netlify: pricing](https://www.netlify.com/pricing/)
- [Google Cloud Run: pricing](https://cloud.google.com/run/pricing)
- [Fly.io: regions](https://fly.io/docs/reference/regions)
- [Fly.io: 2027 region consolidation](https://fly.io/changelog/2027-region-consolidation.md)
- [Techplained: cheapest VPS in India](https://www.techplained.com/cheapest-vps-india)

**This repository**
- `docs/performance/PERFORMANCE_AUDIT.md`
- `docs/performance/OPTIMIZATION_CHECKLIST.md`
- `vercel.json`
- `next.config.ts`
- `src/lib/db/connect.ts`
- `src/lib/evidence/service.ts`
- `src/lib/image-loader.ts`
- `src/lib/legal/privacy.ts`
