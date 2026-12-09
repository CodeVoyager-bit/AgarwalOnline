import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// every page is built per request (force-dynamic), so no incremental cache is needed
export default defineCloudflareConfig({});
