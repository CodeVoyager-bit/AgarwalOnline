import type { NextConfig } from "next";
import { tallyRewrites } from "./src/lib/tally/site";
import { wholesaleRewrites } from "./src/lib/wholesale/site";
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // `npm run dev:lan` (scripts/dev-lan.mjs) serves phones on the same Wi-Fi; Next blocks its dev
  // files for any address it wasn't started on unless it is listed here
  allowedDevOrigins:
    process.env.DEV_LAN === "true"
      ? ["192.168.*.*", "10.*.*.*", "172.*.*.*"]
      : // the browser tests' made-up addresses (E2E_HOST in playwright.config.ts)
        process.env.NEXT_TEST_BUILD === "true"
        ? ["*.test", "*.agarwal.test"]
        : undefined,
  distDir: process.env.NEXT_TEST_BUILD === "true" ? ".next-e2e" : ".next",
  // the Docker image for the shop's own server (Dockerfile) runs the trimmed standalone server; Vercel
  // and `next start` keep the normal output
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // photos are resized by the services that host them (src/lib/image-loader.ts), not by a paid image service
  // Four widths instead of Next's fifteen. Cloudinary counts every new width × format as a transformation
  // on the free plan's 25 credits (68% of them in Nov–Dec 2026 went on resizes): 320 covers thumbnails
  // up to 120px on a 2.6× phone, 640 the product cards, 1280 the product photo at full width on phones
  // up to 430px at 3× (1080 falls just short of most phones, so they'd fetch the next one up), and 1600
  // the zoom viewer, which is also as big as an upload gets (MAX_EDGE in components/photo-input.tsx).
  images: {
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    imageSizes: [320],
    deviceSizes: [640, 1280, 1600],
  },
  // titles, canonicals and share images go in <head> for every visitor, Googlebot included; streamed
  // into <body> instead, a canonical link is ignored. Pages already wait on the database before they render.
  htmlLimitedBots: /.*/,
  // bill PDFs (src/lib/documents/pdf.ts) are drawn by a real Chromium: these load from node_modules at run
  // time, and the serverless Chromium's compressed browser files go along with the PDF route on Vercel.
  // The route is matched with "*", not "[id]": in a glob "[id]" means one letter, i or d, so it never
  // matched and every PDF on Vercel failed without the browser files (tests/next-config.test.ts)
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/api/invoices/*/pdf": ["./node_modules/@sparticuz/chromium/bin/**"],
  },
  experimental: {
    // photo uploads go through server actions, which refuse bodies over 1 MB by default;
    // photos are shrunk in the browser first (components/photo-input.tsx), this is the safety net.
    // Vercel rejects request bodies over 4.5 MB, so stay under that.
    serverActions: { bodySizeLimit: "4mb" },
  },
  // the policies live under /p (src/lib/legal/pages.ts); the short addresses people type, and payment
  // providers ask for, forward there. tests/legal.test.ts keeps this list and the pages in step.
  async redirects() {
    return Object.entries({
      privacy: "privacy-policy",
      terms: "terms-and-conditions",
      refunds: "refunds-and-cancellations",
      shipping: "shipping-and-delivery",
      contact: "contact-and-grievance",
    })
      .map(([key, page]) => ({ source: `/${key}`, destination: `/p/${page}`, permanent: true }))
      // Customize is part of Settings now; the browser keeps the #section across the redirect
      .concat({ source: "/super-admin/customize", destination: "/super-admin", permanent: false });
  },
  // tally.agarwalonline.in is the accountant's side and wholesaler.agarwalonline.in is for shops that buy
  // wholesale: the same app, their own pages (src/lib/tally/site.ts, src/lib/wholesale/site.ts)
  async rewrites() {
    return { beforeFiles: [...tallyRewrites(), ...wholesaleRewrites()], afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            // microphone for voice search (the browser still asks first); microphone=() made it fail every time
            value: "camera=(), microphone=(self), geolocation=(self)",
          },
          {
            key: "Content-Security-Policy",
            // Google Analytics (components/analytics.tsx): the tag from googletagmanager.com, page views to
            // analytics.google.com and *.google-analytics.com. Its ad pings (www.google.com/g/collect,
            // stats.g.doubleclick.net) stay blocked on purpose: the shop doesn't advertise with this data.
            // media-src blob:: the staff Videos panel plays the picked file in the browser for its preview picture.
            value: `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; media-src 'self' blob:; connect-src 'self' https://*.razorpay.com https://analytics.google.com https://*.analytics.google.com https://*.google-analytics.com https://*.googletagmanager.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
          },
          ...(process.env.NODE_ENV === "production"
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ]
            : []),
        ],
      },
    ];
  },
};
export default config;
