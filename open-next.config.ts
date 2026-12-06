import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incrementalCache: Loose Change has no ISR (no revalidate,
// generateStaticParams or unstable_cache), so an R2 bucket would cache nothing.
// OpenNext runs `pnpm build` (plain next build) itself; Workers Builds calls
// `pnpm cf:ci`, so `build` stays plain `next build`.
export default defineCloudflareConfig();
