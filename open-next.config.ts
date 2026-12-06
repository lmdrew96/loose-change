import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incrementalCache: Loose Change has no ISR (no revalidate,
// generateStaticParams or unstable_cache), so an R2 bucket would cache nothing.
// OpenNext runs `pnpm build` (plain next build) itself; Workers Builds calls
// `pnpm cf:ci`. `build` stays plain Next so Vercel keeps working until cutover.
export default defineCloudflareConfig();
