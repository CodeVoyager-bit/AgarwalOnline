# Money: contracts, plan sizes and agency revenue

Part of the 13 December 2026 investment decision ([README](README.md)); builds on the [12 December report](../COST_RESEARCH_2026-12.md).

**How to read the numbers**
- "Before GST" prices are Hostinger's own. Everything else adds 18% GST.
- The Vercel cost is your figure of ₹2,000 a month.
- Your time is valued at **₹500 an hour**. Because you are the developer, that's time you could spend on paid work, not cash out of pocket. So each table shows both "cash" and "including time".
- Agency revenue figures are **illustrations from stated assumptions**, not forecasts.

---

## 1. What Hostinger actually charges

### VPS plans

Source: Hostinger India VPS page, read 13 December 2026 during its Black Friday sale.

| Plan | vCPU / RAM / NVMe / traffic | Regular ("struck") | Sale, 24 months | Paid upfront | Upfront incl. GST | Renewal (24 months) | Renewal incl. GST |
|---|---|---:|---:|---:|---:|---:|---:|
| KVM 1 | 1 / 4 GB / 50 GB / 4 TB | ₹1,649/mo | ₹599/mo | ₹14,376 | **₹16,964** | ₹999/mo | ₹1,179/mo |
| KVM 2 | 2 / 8 GB / 100 GB / 8 TB | ₹2,099/mo | ₹779/mo | ₹18,696 | **₹22,061** | ₹1,199/mo | ₹1,415/mo |
| KVM 4 | 4 / 16 GB / 200 GB / 16 TB | ₹3,499/mo | ₹1,099/mo | ₹26,376 | **₹31,124** | ₹2,399/mo | ₹2,831/mo |
| KVM 8 | 8 / 32 GB / 400 GB / 32 TB | ₹6,199/mo | ₹2,199/mo | ₹52,776 | **₹62,276** | ₹4,399/mo | ₹5,191/mo |

- Your reference prices match Hostinger's page exactly.
- The page says: "All plans are paid upfront. The monthly rate reflects the total plan price divided by the number of months." Free weekly backups are included on every plan.
- **The page showed a sale countdown: "Ends in: 01D:00H:37M"**, i.e. around 14 December. What the price will be after the sale is unknown; the regular prices above are the ceiling.
- **Not on the page:** monthly, 12-month or 48-month prices, and whether the prices include GST. Get these from the cart (purchase checklist in [README](README.md)).

### Refunds (Hostinger India refund policy, revised 24 November 2026)

- A VPS can be refunded **only if both** of these hold:
  - the refund is asked for within 30 days of the payment;
  - more than 180 days have passed since your last VPS refund.
- **Upgrades are not refundable.**
- Payments in cryptocurrency are not refundable.
- After 30 days the policy describes **no refund for unused months**.

### Upgrades and downgrades (Hostinger's VPS upgrade page, 29 October 2026)

- Upgrades are done in hPanel, take up to 10 minutes, and "all your files and configurations will remain unchanged". KVM 8 can't be upgraded.
- **Not stated:** whether the upgrade is prorated, what price it's charged at (sale or regular), whether the IP address stays, and whether the renewal date or renewal price changes.
- **Downgrades** for a VPS aren't documented. Assume a smaller plan means a new server and moving to it.

### Other options

| Option | Price | Notes |
|---|---|---|
| Managed hosting, Business | ₹199–249/mo intro (48 months), renews ₹649 | Node.js apps, shared cap of 120 processes and threads |
| Agency hosting (review site) | ≈ ₹2,499–4,499/mo intro | Up to 100–300 sites; not verified; Node.js support unclear |
| Cloudflare Pages | ₹0 | For static sites; check its terms for commercial use |

---

## 2. One year or two?

The 12-month price wasn't visible, so it's written below as **P₁₂** (monthly price before GST on a 12-month term).

**The deciding fact:** the whole 2-year KVM 2 payment (₹22,061 with GST) is **less than 11 months of Vercel** (₹22,000).
- Even if you abandon the server after 11 months, you've spent no more than staying on Vercel would have cost.
- The 30-day refund also covers the "it doesn't work for us" risk, once per 180 days.

| Term | Cash now | Cash for 24 months of use | Risk |
|---|---:|---:|---|
| 24 months at ₹779 | ₹22,061 | ₹22,061 | Locked in, but cheaper than Vercel after month 11 |
| 12 months at P₁₂ | 12 × P₁₂ × 1.18 | the same again at month 13, at whatever price applies then | Higher monthly price; the renewal price is unknown |
| Monthly billing | about ₹2,070/mo for KVM 1 (review site: $19.49 a month) | ≈ ₹50,000 | No saving over Vercel |

**Rule:** take 24 months, unless the 12-month total comes in under about ₹11,000 with GST (P₁₂ under ₹780). That's unlikely, because Hostinger's discounts get deeper on longer terms.

---

## 3. The seven purchase scenarios (Agarwal Online only, no clients yet)

| # | Scenario | Cash in 24 months | Cash, months 25–48 | Real commitment and risk |
|---|---|---:|---:|---|
| 1 | KVM 2, 1 year | 12 × P₁₂ × 1.18 + year 2 at that time's price | unknown | Higher price per month; no gain unless P₁₂ < ₹780 |
| 2 | **KVM 2, 2 years** | **₹22,061** | ₹33,955 at renewal (or a new sale plan) | ₹22,061 locked after day 30; still cheaper than Vercel after month 11 |
| 3 | KVM 1, then upgrade at month 6 | ₹16,964 + upgrade | renews at the bigger plan's rate | Upgrade cost unknown: **₹3,823** to KVM 2 if charged at the sale difference, **₹9,558** if at the regular difference; upgrades not refundable |
| 4 | KVM 4 now | ₹31,124 | ₹67,940 | ₹9,063 more than KVM 2 over 2 years; **over 4 years ≈ ₹99,000, more than Vercel's ₹96,000** with no clients |
| 5 | KVM 2 now, second server when a client signs | ₹22,061 + second server (≈ ₹16,964–22,061 on a sale) | renewals of both | Second server is paid for by client fees; keeps the shop apart from clients |
| 6 | Stay on Vercel | ₹48,000 | ₹48,000 | No commitment, no upkeep; ₹25,939 more over 2 years than scenario 2 |
| 7 | Monthly-billed trial elsewhere (DigitalOcean/Lightsail, 2–4 GB, India) | ≈ ₹1,300–2,600 per month of trial | — | Costs real money; Hostinger's own 30-day refund is a cheaper trial |

### KVM 2 now and KVM 4 later, or KVM 4 now?

| How Hostinger prices a month-6 upgrade | Upgrade cost (18 months left, incl. GST) | KVM 4 bought now costs, over KVM 2 |
|---|---:|---:|
| Sale-price difference (₹320/mo), prorated | **₹6,797**, and only if you need it | ₹9,063, whether you need it or not |
| Regular-price difference (₹1,400/mo) | **₹29,736** | ₹9,063 |

**So the answer depends on a question only Hostinger support can answer** (README, question 2).

- Even if upgrades turn out expensive, a **second server** is usually the better way to grow: it keeps Agarwal Online apart from client work.
- On renewal, KVM 4 costs ₹1,416 a month more than KVM 2.

### Bought KVM 4 but only needed KVM 1?

- That's ₹14,160 overspent over 2 years.
- There's no documented downgrade. At renewal, buy a new small plan on sale and move to it; with Docker that's an hour or two.

**At renewal, compare** renewing (KVM 2 at ₹1,415/mo) with buying a new sale plan and moving (≈ ₹919/mo, if sales continue). Check whether existing customers get sale prices on new servers.

---

## 4. The ten architectures over 1–4 years (Agarwal Online alone)

Cash, including GST. Atlas and Cloudinary stay on their free plans unless stated.

| # | Architecture | Upfront | 12 mo | 24 mo | 36 mo | 48 mo | Move effort | Upkeep/mo |
|---|---|---:|---:|---:|---:|---:|---|---|
| 1 | Vercel + Atlas + Cloudinary (today) | 0 | 24,000 | 48,000 | 72,000 | 96,000 | — | ≈ 0.25 h |
| 2 | KVM 1 + Atlas + Cloudinary | 16,964 | 8,482 | 16,964 | 31,110 | 45,256 | 20–24 h | 1–1.5 h |
| **3** | **KVM 2 + Atlas + Cloudinary** | **22,061** | **11,031** | **22,061** | **39,039** | **56,016** | **20–24 h** | **1–1.5 h** |
| 4 | KVM 2 + MongoDB and photos on the VPS | 22,061 | 11,031 | 22,061 | 39,039 | 56,016 | +10–14 h | 1.5–2.5 h |
| 5 | KVM 4, everything self-hosted, many apps | 31,124 | 15,562 | 31,124 | 65,094 | 99,064 | 30–40 h | 2–4 h |
| 6 | KVM 2 for the shop + KVM 2 for clients | 44,122 | 22,061 | 44,122 | 78,077 | 112,032 | +8 h | +0.5–1 h per client |
| 7 | App server KVM 2 + database server KVM 1 | 39,025 | 19,513 | 39,025 | 70,148 | 101,272 | +10 h | 2–3 h |
| 8 | Managed hosting (small apps) + KVM 2 (shop) | 36,164 (48-mo managed) | — | — | — | ≈ 70,100 | +8 h per app | +0.25 h per app |
| 9 | Vercel Pro hosting the shop and client apps | 0 | 24,000 + usage over $20 | 48,000 + usage | … | … | ≈ 1 h per app | ≈ 0.25 h |
| 10 | Cloudflare Pages (static) + a VPS (dynamic) | as 3 or 6 | +0 | +0 | +0 | +0 | 1–2 h per static site | ≈ 0 |

- Months 25–48 are priced at renewal. Option 8's 48-month figure is ₹14,103 for managed hosting plus option 3's ₹56,016.
- **Same cash for options 3 and 4:** they differ in risk and upkeep, not money (see [TECHNICAL](TECHNICAL.md) §3).
- **Option 9 can't be priced without the Vercel invoice.** If the shop uses well under the $20 of included usage, small client apps in the same Pro team may cost little or nothing extra. That makes it the **safer alternative** for an agency with few clients (see README).

### Including your time (architecture 3 against Vercel)

- **Cash saving:** ₹1,081 a month during the sale term; ₹585 a month after renewal.
- **One-time move:** about 20 hours (≈ ₹10,000).

| Upkeep a month | Saving after time, sale term | Saving after time, renewal | 2-year net after the move |
|---|---:|---:|---:|
| 0.5 h | ₹831 | ₹335 | **≈ +₹9,900** |
| 1 h | ₹581 | ₹85 | **≈ +₹3,900** |
| 3 h | −₹419 | −₹915 | ≈ −₹20,100 |
| 5 h | −₹1,419 | −₹1,915 | ≈ −₹44,100 |
| 10 h | −₹3,919 | −₹4,415 | ≈ −₹104,100 |

Also allow about one 4-hour incident a year (≈ 0.33 h a month).

**Honest reading:** for the shop alone, a VPS is **clearly cheaper in cash** (≈ ₹26,000 over 2 years) but **only about break-even once your time is counted**. The server earns its keep when it also carries n8n, staging and paying clients.

---

## 5. Agency revenue model

### Assumptions (change them and the conclusions move)

**Packages:**
- Static site ₹399/mo, served from Cloudflare Pages at no cost to us.
- Small web app ₹999/mo.
- Shop or management app ₹1,999/mo.

**Mix:** 40% static, 45% small app, 15% shop. That's **≈ ₹1,000 a month** on average; the tables use **₹900**, to allow for discounts.

**Payments:** 90% of invoices collected on time; churn is covered by the growth scenarios.

**Support:** 0.75 hours per client a month (₹375). Development is billed separately.

**Server for client apps** (never the shop's server), based on the capacity estimates in [TECHNICAL](TECHNICAL.md) §6:

| Clients | Client server(s) |
|---|---|
| 1–3 | KVM 1 |
| 4–10 | KVM 2 |
| 11–20 | KVM 4 |
| 30 | KVM 4 + KVM 2 |
| 50 | 2 × KVM 4 + KVM 2 |

### Monthly, at steady state (sale-term prices, before income tax)

| Paying clients | Collected | Client servers | Cash margin | Support time | Margin after time |
|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 | 0 | 0 |
| 2 | 1,620 | 707 | 913 | 750 | 163 |
| 5 | 4,050 | 919 | 3,131 | 1,875 | 1,256 |
| 10 | 8,100 | 919 | 7,181 | 3,750 | 3,431 |
| 20 | 16,200 | 1,297 | 14,903 | 7,500 | 7,403 |
| 30 | 24,300 | 2,216 | 22,084 | 11,250 | 10,834 |
| 50 | 40,500 | 3,713 (incl. ≈ ₹200 backup storage) | 36,787 | 18,750 | 18,037 |

- **After renewal**, servers cost about 1.5–2.2 times more: at 10 clients ≈ ₹1,415 (cash margin ₹6,685); at 50 ≈ ₹7,300 (₹33,200).
- **Yearly revenue collected:** 10 clients ≈ ₹97,200; 20 ≈ ₹194,400; 50 ≈ ₹486,000.
- **Break-even:** 1 client covers a KVM 1 in cash; about 2 clients once time is counted.

### Over 24 months

| Growth | Clients at month 12 → 24 | Collected | Servers | Cash profit | After time |
|---|---|---:|---:|---:|---:|
| Slow | 2 → 5 | ≈ 43,700 | ≈ 12,700 (KVM 1 from month 6) | ≈ 31,000 | ≈ 10,800 |
| Moderate | 5 → 12 | ≈ 106,900 | ≈ 19,300 (KVM 2 from month 3) | ≈ 87,600 | ≈ 38,100 |
| Aggressive | 10 → 30 | ≈ 243,000 | ≈ 36,700 | ≈ 206,300 | ≈ 93,800 |

**Not included above:**
- About **6–8 days (≈ ₹24,000–32,000 of time)** to build the agency set-up once: Coolify, templates, image module, backups, monitoring.
- GST registration, needed once service turnover passes ₹20 lakh a year (ask your accountant).
- Income tax.

**What the model says:**
- Server cost is a small share of agency revenue. Support hours and getting paid on time decide the profit.
- **So there's no case for buying a big server ahead of clients.** Buy capacity when signed clients pay for it.

### Indian market check

Review sites and agency blogs (not authoritative) put **basic website care at ₹2,000–5,000 a month** and simple static sites at about ₹300 a month, with hosting priced separately.

The packages above sit at the low end. That suits small local businesses in Raigad, as long as:
- the hours included are capped;
- extra work is billed at an hourly rate;
- third-party charges are passed through at cost: SMS, WhatsApp, payment-gateway fees and domain renewals.

**Never sell "unlimited changes" inside a hosting fee.**

---

## 6. Other providers, again (only those that are realistic)

| Provider | Setup | ₹/mo incl. GST | Term | Verdict |
|---|---|---:|---|---|
| Hostinger KVM 2 | India | 919 → 1,415 | 24-month prepay | Cheapest for the resources, if you're willing to prepay |
| Contabo | Navi Mumbai, billed in euros | ≈ 900–1,000 (Cloud VPS 4 ≈ €8.16 on a 24-month term, incl. VAT; Indian GST treatment unclear) | 1–24 months | Plausible alternative; specs per plan not verified |
| DigitalOcean | Bangalore, 2 GB | ≈ 1,275 | monthly | Safer commitment, costs more |
| AWS Lightsail | Mumbai, 2 GB | ≈ 1,100–1,300 | monthly | As above |
| E2E Networks | Indian provider, INR invoices | ≈ 2,400+ for 8 GB plans (prices seen were older) | monthly | Costs more; useful if an Indian GST invoice matters |
| Oracle Always Free | Mumbai/Hyderabad | 0 | — | Good **only for staging or backups**: capacity often runs out and idle accounts can be closed |
| Railway / Render / Cloud Run / Netlify | Singapore or usage-billed | ≈ 600–2,100+ | monthly | No saving for an always-on shop |

**Paying monthly with no lock-in** (DigitalOcean or Lightsail ≈ ₹1,275) saves only ≈ ₹725 a month against Vercel. **Prepaying Hostinger for 2 years is the better deal**, because its 30-day refund already covers the risk of committing.

## Sources

**Hostinger**
- [India VPS page](https://www.hostinger.com/in/vps-hosting)
- [India refund policy](https://www.hostinger.com/in/legal/refund-policy)
- [How to upgrade a VPS](https://www.hostinger.com/support/1583229-how-to-upgrade-a-vps-server-at-hostinger/)
- [Node.js limits for web and cloud plans](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
- [Pricing (India, Hindi)](https://www.hostinger.com/in-hi/pricing)

**Review sites and other providers**
- [Zoutons: Hostinger VPS price India 2026](https://zoutons.com/news/hostinger-vps-price-india-2026)
- [HostAdvice: Hostinger India pricing](https://hostadvice.com/hosting-company/hostinger-reviews/hostinger-india-pricing/)
- [Contabo: VPS price in India](https://contabo.com/blog/vps-price-in-india/)
- [E2E Networks: pricing](https://www.e2enetworks.com/pricing.md)

**Market prices**
- [Aarav Infotech: website maintenance cost in India 2026](https://www.aaravinfotech.com/blog/website-maintenance-cost-in-india-2026-what-you-should-actually-be-paying)
- [upGrowth: website maintenance cost (PDF)](https://upgrowth.in/wp-content/uploads/2026/04/website-maintenance-cost-in-india-and-global-slides-1.pdf)
