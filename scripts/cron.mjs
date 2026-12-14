// Runs one of the shop's scheduled jobs on its own server, where Vercel's cron (vercel.json) doesn't
// exist: Coolify's Scheduled Tasks run `node scripts/cron.mjs <job>` inside the app's container, which
// calls the same /api/cron/<job> route Vercel calls, with the same secret. Plain Node, no dependencies.
//   node scripts/cron.mjs expire-reservations | retention | publish-scheduled | stock-report
// The schedules, in UTC as in vercel.json, are in docs/hosting/HOSTINGER_RUNBOOK.md.
const job = process.argv[2];
if (!/^[a-z0-9-]+$/.test(job ?? "")) {
  console.error("usage: node scripts/cron.mjs <job>");
  process.exit(2);
}
if (!process.env.CRON_SECRET) {
  console.error("CRON_SECRET is not set");
  process.exit(2);
}
const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/api/cron/${job}`, {
  headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  // the hourly stock report sends emails; give it time
  signal: AbortSignal.timeout(5 * 60_000),
});
console.log(`${job}: ${response.status} ${await response.text()}`);
process.exit(response.ok ? 0 : 1);
