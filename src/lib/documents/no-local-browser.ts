/**
 * Stands in for Playwright and the serverless Chromium in the Cloudflare build (next.config.ts), where
 * bills are drawn by Cloudflare's own browser (pdf.ts) and neither package could run.
 */
const none = null;
export const chromium = none;
export default none;
