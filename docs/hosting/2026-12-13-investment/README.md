# Infrastructure investment decision, 13 December 2026

**Decision for:** Agarwal Online and the future agency.

**Builds on:** the [12 December cost research](../COST_RESEARCH_2026-12.md), which is unchanged.

**This was planning only:** nothing was bought, deployed, moved or changed on the live shop.

| File | Covers (brief deliverables) |
|---|---|
| **README.md** (this file) | Summary, the decision, answers to all 22 questions, three options, risk register, purchase checklist, questions for Hostinger, agency packages and offboarding, priorities (1, 16, 17, 18, 20) |
| [MONEY.md](MONEY.md) | Hostinger's prices and terms, 1 vs 2 years, KVM 1/2/4, seven purchase scenarios, ten architectures over 1–4 years, upkeep time, agency revenue, other providers (2, 3, 4, 13) |
| [TECHNICAL.md](TECHNICAL.md) | Re-checked audit, live speed, database strategy and migration, photos, many clients and Coolify, capacity, deploy template, managed hosting, extra services, security, 16 failure scenarios, backups, benchmark plan, file-by-file changes, roadmap, exit (5–12, 14, 15, 19) |

---

## 1. The short version

- **Today's shop is fast.** Measured this morning: pages answer in **0.16–0.18 s** (median). A VPS won't make warm pages noticeably faster. What it removes is the **cold start** after a quiet spell (3.6 s when last measured) and the ₹2,000 monthly bill.
- **The money:**
  - Hostinger KVM 2 for 24 months costs **₹22,061 including GST**, less than 11 months of Vercel.
  - That saves **≈ ₹24,000 in cash over two years**.
  - Counting your time at ₹500 an hour, the shop alone is **about break-even**.
  - The server pays for itself properly once it also runs staging, n8n, and **paying clients on a separate server**.
- **Recommendation:**
  - **Buy KVM 2, 24 months, India**, at the sale price, **only if** you can give about **4–5 working days within the next 30 days**.
  - Hostinger's 30-day refund is the trial: test on staging, move the shop only if it passes, and ask for a refund by **day 25** if it doesn't.
  - **Don't buy KVM 4.**
  - **Don't move MongoDB yet.**
  - **Keep Cloudinary.**
- **Most urgent, whatever you decide:** the shop's database has **no independent backup** (Atlas's free plan keeps none). That risk exists on Vercel too, and it costs ₹0 to fix.

**Time-sensitive:** Hostinger's page showed a sale countdown ending around **14 December 2026**. The ₹779-a-month price may not be there after that. If it's gone:
- **don't pay more than ₹999 a month before GST** (₹28,292 for 24 months including GST);
- wait for the next sale (Hostinger runs them often, but that can't be relied on).

---

## 2. Answers to the 22 questions

| # | Question | Answer |
|---|---|---|
| 1 | Should I move away from Vercel? | **Yes, conditionally:** after the staging test passes, within the 30-day refund window. Keep Vercel (crons off) for one month as the way back. If the test fails, stay |
| 2 | Should I purchase Hostinger? | **Yes, if** you can spend 4–5 working days on set-up and testing in the next 30 days. **If not, don't buy in this sale**: an unused prepaid server is the worst outcome |
| 3 | Which exact plan? | **KVM 2** (2 vCPU, 8 GB, 100 GB NVMe), India (Mumbai) data centre, plain Ubuntu 24.04 LTS |
| 4 | One year or two? | **Two.** ₹22,061 for 24 months is less than 11 months of Vercel, and the 30-day refund covers the early risk. Take one year only if the cart shows 12 months under ≈ ₹11,000 including GST (unlikely) |
| 5 | Maximum acceptable price? | **₹999 a month before GST on the 24-month term** (₹23,976 upfront, ₹28,292 with GST). Above that, wait for a sale or compare Contabo (Navi Mumbai) |
| 6 | Is KVM 4 worth it? | **No, not now.** It costs ₹9,063 more over 2 years, and over 4 years (with renewal) **₹99,064, more than Vercel's ₹96,000**, with no clients. Growth is better served by a second server that keeps the shop apart. KVM 4 only makes sense for the maximum-profit option below |
| 7 | Move MongoDB immediately? | **No.** It saves only milliseconds on a 160-ms page. Move it when Atlas's caps bite: throttling alerts, storage over 400 MB, operations near 100 a second, or weekly transfer near 10 GB. Rehearse first (TECHNICAL §3) |
| 8 | Share one MongoDB among client apps? | **Yes, for small client apps:** one MongoDB per **client** server, with a separate database and user per client and small connection pools. **Never on the shop's server.** Clients with payments, sensitive data or real growth get their own Atlas cluster in **their own** Atlas account |
| 9 | Keep Cloudinary? | **Yes, for the shop**, with the new 320/640/1280/1600 widths (not live yet). Move the shop's photos only if credits stay above ≈ 20 of 25 a month after the trim goes live |
| 10 | R2 or Hostinger storage for photos? | **R2**, for every new client app, through the reusable Sharp module (TECHNICAL §4). **Not the VPS disk:** it ties photos to one server, needs its own backups, and has no CDN |
| 11 | Use Coolify? | **Yes.** It's free (Apache-2.0), closest to Vercel, and manages several servers from one panel. Build the shop's images in GitHub Actions, not on the server. Only you use the panel; clients never get Coolify access |
| 12 | How many client apps initially, safely? | **On the shop's server: none** (staging and n8n only). **Static sites: as many as you like on Cloudflare Pages** (₹0). **On a separate client server:** KVM 1 ≈ 3 small apps; KVM 2 ≈ 8–10 sites in a normal mix (≈ 5 small apps + 1–2 medium) |
| 13 | Which extra services are worth running? | **Now:** staging copy, restic backups to R2, an external uptime monitor (hosted outside the VPS). **After the move:** n8n (owners' daily summary, WhatsApp order updates, a Tally export file). **Not:** Redis, a Grafana stack, MinIO, PostgreSQL (until a client needs it), AI stacks |
| 14 | When to buy a second server? | **When the first paying dynamic client app is signed.** Buy it on a sale, with its cost covered by that client's fee. Add more when a client server holds above 75% memory for a week, CPU steal is above 5%, or disk is above 70% (TECHNICAL §6) |
| 15 | When to keep Agarwal Online apart from client work? | **From day one.** It has the most customer data and the most revenue. If you take the maximum-profit option instead, separate it at the first of: a client handling payments or sensitive data, more than 10 dynamic client apps, the shop slowing at a rush, or any security incident |
| 16 | Expected total over two years? | **The shop: ≈ ₹24,000 in cash** (₹22,061 server + one month's Vercel overlap ₹2,000; R2 and Cloudflare ₹0). Optional Atlas free-cluster backup if offered: up to ≈ ₹6,000. **Time:** ≈ 20 h to move + 1–1.5 h a month. A client server comes on top (₹16,964–22,061 on a sale), paid from client fees |
| 17 | Expected cost after renewal? | KVM 2 renews at ₹1,199 + GST = **₹1,415 a month (₹33,955 per 2 years)**. Or ≈ ₹919 a month if you buy a new sale plan and move to it (≈ 2 h with Docker). **Four years: ₹56,016 against Vercel's ₹96,000** |
| 18 | How much can I realistically save? | **Cash:** ≈ ₹24,000 in the first 2 years and ≈ ₹14,000 in the next 2, so **≈ ₹38,000 over 4 years**. **Counting your time:** ≈ ₹4,000 over 2 years at 1 h a month; a loss above ≈ 1.5 h a month. The saving is real only if upkeep stays at or under an hour a month |
| 19 | How much recurring agency revenue? | **An illustration, not a forecast.** At ≈ ₹900 per client a month: 5 clients ≈ ₹4,050 a month; 10 ≈ ₹8,100 (≈ ₹97,000 a year); 20 ≈ ₹16,200; 50 ≈ ₹40,500. **Moderate growth** (5 clients at month 12, 12 at month 24) ≈ ₹1.07 lakh collected and ≈ ₹88,000 cash profit over 2 years, before ≈ 6–8 days of set-up (MONEY §5) |
| 20 | Biggest risks? | (1) No independent database backup today. (2) You're the only person who can fix things. (3) A subtle break during the move: sign-in secret, crons running twice, server-action errors across deploys, spoofable visitor address, PDF fonts. (4) Prepaid money on unclear upgrade and downgrade terms. (5) Upkeep creep eating the saving. (6) Hostinger's CPU throttling with no alert. Full register in section 4 |
| 21 | What would make you recommend staying on Vercel? | Any of these: you can't find 4–5 days in the next 30; upkeep is likely to exceed 1.5 h a month with no clients within 6 months; the staging test fails the pass marks; the sale price is gone and the price is above ₹999 a month before GST; Hostinger's answers reveal bad terms (short grace period before deletion, no agency use); or the Vercel invoice shows the real cost is well below ₹2,000 |
| 22 | What information or test would change this? | (a) Hostinger's answers in section 6. (b) Round trip from the VPS to Atlas: above ≈ 10 ms brings the database move forward. (c) Staging results: memory peak, CPU steal, operations per signed-in page, cold start on Vercel today. (d) Cloudinary credits after the width trim. (e) The Vercel invoice. (f) Signed clients: 5 or more dynamic apps within 3 months points to the maximum-profit option |

---

## 3. Three ways to do it

### Primary (recommended): the shop on its own KVM 2, clients separate

```
Cloudflare (DNS, CDN, rate limit) ──► KVM 2, Mumbai ── Coolify
                                        ├─ Agarwal Online (Next.js, Chromium for bills)
                                        ├─ staging copy (own database)
                                        └─ n8n (later)
           Atlas M0 (Mumbai) ◄────────┘   Cloudinary free (shop photos)
           restic ──► Cloudflare R2 (encrypted backups)
Client static sites ──► Cloudflare Pages (₹0)
First paying dynamic client ──► second server (KVM 1 or 2, on a sale) + shared MongoDB + R2 photos
```

- **Cost:** ≈ ₹24,000 over 2 years for the shop.
- **Right when:** you can give 4–5 days now and about 1 hour a month after, and you want the agency to grow without risking the shop.

### Safer: stay on Vercel; buy a VPS only for clients

- **The shop:** stays on Vercel Pro. Add independent backups (GitHub Actions → R2) and put the width trim live.
- **Static client sites:** Cloudflare Pages.
- **Client apps:** either in the same Vercel Pro team, if the invoice shows usage well under the included $20, or on a Hostinger KVM 1 bought on a sale when the first paying app signs.
- **Cost:** ₹48,000 over 2 years for the shop, + ₹16,964 for a KVM 1 once clients pay for it.
- **Right when:**
  - you can't do the move in the next 30 days;
  - the staging test fails;
  - the shop's uptime matters more to you than ≈ ₹1,000 a month;
  - your time is better spent selling to clients than looking after servers.

### Maximum profit: one KVM 4 for everything

```
Cloudflare ──► KVM 4, Mumbai ── Coolify
                 ├─ Agarwal Online + staging + n8n
                 ├─ shared MongoDB (clients; the shop stays on Atlas)
                 └─ ≈ 20–25 client sites (in a normal mix), each with memory/CPU limits
```

- **Cost:** ₹31,124 for 2 years. That's ≈ ₹7,900 less than a KVM 2 + KVM 1 pair, with the most room for clients.
- **Right only when:**
  - **5 or more dynamic client apps are signed** (not hoped for) within about 3 months;
  - no client handles payments or sensitive data;
  - you accept that a client mistake or a server problem can take the shop down with it.
- **Separate the shop** as soon as one of question 15's conditions is met.
- **Without the clients:** it's the most expensive of the three over 4 years.

---

## 4. Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Database lost or damaged, with no independent backup | low | **severe** | Daily (later hourly) encrypted dump to R2 **now**, a restore test every month; Atlas free backup preview if offered |
| 2 | You're unavailable during an outage | medium | high | One-page runbook; a second trusted person with emergency access; alerts to both of you |
| 3 | The move breaks sign-in, crons, server actions or PDFs | medium | high | Staging test first; copy the auth secret exactly; turn off Vercel's crons at switch-over; fixed action key and `deploymentId`; Devanagari fonts in the image; Vercel kept a month as the way back |
| 4 | Visitor address can be faked behind a proxy (rate limits bypassed) | high if not fixed | medium | One helper that trusts only Cloudflare's header (TECHNICAL §14), before the move |
| 5 | Prepaid money locked on terms that turn out bad | medium | medium | Get Hostinger's answers in writing first; decide on the refund by day 25; buy capacity only for signed clients |
| 6 | CPU credits run out and the server slows without warning | low–medium | medium | Build images in GitHub Actions; watch CPU steal; move heavy jobs off-peak |
| 7 | Upkeep takes longer than an hour a month | medium | medium (saving gone) | Log the hours; at month 6, if above 1.5 h a month, go back to Vercel for the shop |
| 8 | Subscription lapses and the server is deleted | low | **severe** | Auto-renew with a valid card; reminders at 30 and 7 days; off-server backups |
| 9 | A client app slows or breaches the server | medium (as clients grow) | high | Never on the shop's server; per-client limits, users, networks and tokens |
| 10 | Atlas free caps reached during a rush | low–medium | high | Watch Atlas's metrics; rehearsed database move ready (TECHNICAL §3) |
| 11 | Client data protection (DPDP, CERT-In) | medium | high | A data processing agreement with each client; logs kept 180 days; a lawyer's check |
| 12 | Clients pay late or leave | medium | medium | Annual prepay discount, auto-suspend after 15 days unpaid, offboarding policy (section 7) |

---

## 5. Purchase checklist

You do this; I don't buy anything.

**Before paying**
1. Check that this Hostinger account hasn't had a VPS refund in the last 180 days. If it has, there's no trial refund, so wait.
2. Ask Hostinger support the questions in section 6 by chat, and save the transcript. If they can't answer before the sale ends, rely on the 30-day refund.
3. Block 4–5 working days in the next 30 for set-up and the staging test.

**In the cart**

4. Plan **KVM 2**, term **24 months**. The total must be **≤ ₹18,696 + GST** (ceiling ₹23,976 + GST).
5. Location: **India**. If there's a choice of data centre, pick Mumbai.
6. Operating system: **plain Ubuntu 24.04 LTS** (Coolify goes on with its official script).
7. Decline paid add-ons: daily backups, extra IPs, email, domain. The weekly backup is free.
8. Put the business name and your **GSTIN** on the invoice if you have one, to claim back the 18% GST.
9. Pay by card or UPI. **Not crypto**: crypto payments can't be refunded.

**Straight after**

10. Turn on 2FA for the Hostinger account and save the invoice.
11. Calendar reminders:
    - **day 25**: refund decision;
    - **month 22**: renewal decision (compare renewing, a new sale plan, and other providers);
    - 30 and 7 days before expiry.
12. Then Stage 1 in TECHNICAL §15. **Nothing on the live shop changes without your approval.**

---

## 6. Questions for Hostinger support

1. What are the **12-month and monthly** prices for KVM 1, 2 and 4 in India, and do the shown prices include GST?
2. How is a **mid-term upgrade** charged: the difference at the sale price or the regular price, prorated or not? Does it change the renewal date or the renewal price?
3. Does the **IPv4 address** stay the same after an upgrade?
4. Can a VPS be **downgraded**? If not, are unused months credited if I move to a new, smaller server?
5. Will the renewal be **₹1,199 a month for 24 months**? Can an existing customer buy another server at a sale price?
6. Which **India data centre** will it be in (Mumbai)? Can I choose it, and move it later?
7. **CPU fair use:** what sustained CPU can a KVM 2 use, how are CPU credits counted, and is there any warning before throttling?
8. Is there an **uptime SLA** with service credits?
9. After expiry, **how long is the grace period** before the server and its data are deleted?
10. May I host websites for **my own paying clients** on the VPS (agency or reseller use)?
11. Will the invoice carry **my GSTIN** for input tax credit?
12. How many **snapshots** are included, and how long are the weekly backups kept?
13. Are outbound **mail ports (465/587)** open? The shop sends mail through Hostinger's SMTP.
14. Is a refund within 30 days of a new VPS **in full**, and how long does it take?

---

## 7. Agency packages and offboarding

### Packages

**These are suggestions:** check them against local competitors. Market guides put basic website care at ₹2,000–5,000 a month.

| Package | Monthly | Includes | Hosted on |
|---|---:|---|---|
| Static site | ₹399 (₹3,999 a year) | HTTPS, uptime check, 30 min of changes a month | Cloudflare Pages |
| Small web app | ₹999 | Daily backups kept 14 days, security updates, uptime monitor, 1 h of changes, reply next working day | client server, shared MongoDB |
| Shop or management app | ₹1,999 | Backups every 6 h (hourly on request), staging, PDFs and email, 2 h of changes, same-day reply for outages | client server |
| Dedicated | from ₹3,999 + server at cost | Its own server or Atlas cluster, its own backups | separate |

- **One-time set-up fee** per app.
- **Extra work** billed hourly.
- **Annual prepay:** 2 months free (matches your prepaid server costs).
- **Passed through at cost:** SMS, WhatsApp, payment-gateway fees, domains and paid APIs.
- **Never "unlimited changes".**

### Offboarding policy (put it in each client's agreement)

1. 30 days' notice on either side.
2. On leaving, the client gets:
   - a database export (MongoDB dump, plus CSV for main tables);
   - their photos (a copy of their R2 bucket, or a zip);
   - their code (already in their own GitHub repository);
   - the list of settings, with secrets handed over securely, then rotated;
   - DNS handed over, and a 1-hour handover call.
3. Their data is deleted from servers 30 days after handover. Backups expire under the normal retention (state the date), and deletion is confirmed in writing.
4. Unpaid for 15 days: service suspended. Data kept 30 more days, then offboarding.
5. **Ownership:**
   - the client owns their domain, their data and (once paid) their app's code;
   - your templates and the image module stay yours, licensed to them.
6. Alongside the agreement: a short **data processing agreement** (you process their customers' data under the DPDP Act). Have a lawyer check both.

---

## 8. Priorities, in order

1. **Now, ₹0, whatever you decide:** an independent nightly backup of the shop's database to R2, plus a test restore. (Check Atlas → Backup for the free-cluster preview too.)
2. **Now:** put the photo-width trim live (it's in `next.config.ts` on dev, uncommitted, with its test). Re-read the Cloudinary dashboard 2–4 weeks later.
3. **Before the sale ends:** decide on KVM 2 for 24 months (section 5). If you buy, the 30 days start.
4. **Days 1–10:** server set-up, Coolify, monitor, backups, staging. These code changes, which **need your approval**:
   - the visitor-address helper;
   - a fixed action key and `deploymentId`;
   - a health check route;
   - a Dockerfile and deploy workflow;
   - the privacy policy naming Hostinger.
5. **Days 10–20:** the staging test against the pass marks (TECHNICAL §13), plus a rehearsed restore and rollback.
6. **Day ≤ 25:** move the shop, or ask for the refund. Keep Vercel (crons off) for one month after the move.
7. **Agency:**
   - static sites on Pages from day one;
   - the first paying dynamic client → a second server;
   - Sharp + R2 photos and `@react-pdf` bills as the default for new apps.
8. **Later, only when measurements say so:** move MongoDB off Atlas; move the shop's photos to R2; add servers.
9. **Month 6:** check upkeep hours. Above 1.5 h a month with no clients → move the shop back to Vercel.
10. **Month 22:** the renewal decision.

---

## 9. What's measured, what's estimated, what's unverified

**Measured or read directly:**
- the live speed this morning (25 loads per page);
- the Cloudinary dashboard (your screenshot);
- the code facts (files and lines in TECHNICAL);
- Hostinger's VPS prices, refund policy, upgrade page and Node.js limits (their own pages, 13 December);
- Atlas free limits, R2 prices, and the n8n, MongoDB, Coolify and Dokploy licences (official pages);
- the self-hosting requirements in Next.js's own guide.

**Estimated:**
- memory per app and apps per server;
- the signed-in shopper ceiling now;
- upkeep hours;
- database round trips from Hostinger;
- agency revenue and the client mix;
- backup sizes;
- the move's effort.

**Not verified (confirm before relying on them):**
- 12-month and monthly prices, and GST on the shown prices;
- upgrade proration and price, the IP after an upgrade, downgrades;
- the SLA;
- agency or reseller use;
- the grace period after expiry;
- the sale's end date;
- Hostinger Agency plan prices and Node.js support;
- the Atlas free-backup preview;
- GitHub's Actions pricing change and GHCR storage limit;
- Coolify's idle memory and its roles today;
- CapRover's licence;
- Contabo's plan details;
- the legal readings of the SSPL and the n8n licence, and how DPDP and CERT-In apply.
