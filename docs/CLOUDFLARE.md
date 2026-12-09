# Running the shop on Cloudflare Workers

The `cloudfare` branch runs the same Next.js app on Cloudflare Workers through OpenNext. Vercel, `npm run dev`, the tests and the scripts work as before: everything Cloudflare-only is switched on by being inside a Worker or by `npm run cf:build`.

## What is different on Cloudflare

| Part | On Vercel | On Cloudflare |
|---|---|---|
| Database | one pool of connections per server copy | a connection per request (Workers can't share one between requests), opened by the first query and closed by `worker.ts` once the page is sent: about 0.3 s more on pages that query |
| Bill PDFs | Chromium in the function (`@sparticuz/chromium`) | Cloudflare's browser (`BROWSER` binding, `@cloudflare/playwright`); the free plan allows 10 browser minutes a day |
| Scheduled jobs | 27 entries in `vercel.json` | two timers in `wrangler.jsonc`, mapped to the same `/api/cron/...` routes in `worker.ts` |
| Index build once per deployment | `VERCEL_DEPLOYMENT_ID` | `CF_VERSION_METADATA` binding |
| Warm connection at start | `src/instrumentation.ts` | skipped (no I/O outside a request) |

Files: `wrangler.jsonc`, `open-next.config.ts`, `worker.ts`, `src/lib/db/request-scope.ts`, the Cloudflare parts of `src/lib/db/connect.ts` and `src/lib/documents/pdf.ts`, and `public/_headers`.

## Commands

- `npm run cf:build`: the Worker in `.open-next/` (needs the same environment values as a Vercel build).
- `npm run cf:preview`: build, then run it locally in Cloudflare's runtime (`wrangler dev`) at http://localhost:8787. Settings come from `.dev.vars`; never point it at the live database for write tests.
- `npm run cf:deploy`: build and deploy (needs `npx wrangler login`).

**The build copies `.env` into the Worker.** Deploy from a checkout whose `.env` holds only what production should have, or better, from Workers Builds (no `.env` there) with the values set in the dashboard.

## Setting it up

1. Workers paid plan ($5 a month). The Worker is about 4 MB compressed and pages need more than the free plan's 10 ms of CPU, so the free plan is not enough.
2. Workers & Pages → `agarwalonline` → Settings → Variables and Secrets: add every key from `.env.example` with the production values (`MONGODB_URI`, `APP_ORIGIN`, `BETTER_AUTH_SECRET`, `CRON_SECRET`, SMTP, Google, Razorpay, Cloudinary, VAPID, `GA_MEASUREMENT_ID`, …). Copy `BETTER_AUTH_SECRET` exactly, or every shopper is signed out.
3. Workers Builds (already connected to the GitHub repo): build command `npm run cf:build`, deploy command `npx opennextjs-cloudflare deploy`, and `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` as a **build** variable too (Next.js reads it while building).
4. Test on `agarwalonline.<your-subdomain>.workers.dev`: browse, sign in (add that address to Google's allowed redirect URLs first), basket, checkout, a bill PDF, an email. Use a copy of the database for anything that writes.
5. Switch the domain: move `agarwalonline.in`'s nameservers from Hostinger to Cloudflare (turn DNSSEC off at Hostinger first; copy the MX, SPF, DKIM and DMARC records by hand so mail keeps working), then add `agarwalonline.in` and `www` as Custom Domains of the Worker. Keep the Vercel project for a week as the way back.

## Not done or not checked yet

- Email through Hostinger SMTP from a Worker (nodemailer over `node:net`/`node:tls`) is untested; Cloudflare's own Email Service (beta) is the fallback.
- Bill PDFs through the `BROWSER` binding are untested (the local run had no browser).
- `/api/catalog/all` asks for a 30 s CDN cache; responses from a Worker aren't cached by Cloudflare's CDN unless the code uses the Cache API, so each call is answered by the Worker (from its own memory cache).
- Placement `aws:ap-south-1` follows Cloudflare's documented format; check after the first deploy that the Worker runs beside Mumbai.
