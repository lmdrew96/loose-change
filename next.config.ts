import type { NextConfig } from "next";

// Production PUBLIC values (they ship to the browser anyway). The Cloudflare
// build container has no .env file and its build variables don't reliably
// reach `next build`, so these are the fallback. Locally, .env.local is loaded
// first and wins; on a production Workers build, `convex deploy --cmd` sets
// NEXT_PUBLIC_CONVEX_URL itself. Keep in sync with `vars` in wrangler.jsonc.
const PROD_PUBLIC = {
  NEXT_PUBLIC_CONVEX_URL: "https://exuberant-malamute-31.convex.cloud",
  NEXT_PUBLIC_CONVEX_SITE_URL: "https://exuberant-malamute-31.convex.site",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsuY2hhbmdlLmFkaGRlc2lnbnMuZGV2JA",
  NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
  NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
};

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL ?? PROD_PUBLIC.NEXT_PUBLIC_CONVEX_URL,
    NEXT_PUBLIC_CONVEX_SITE_URL:
      process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? PROD_PUBLIC.NEXT_PUBLIC_CONVEX_SITE_URL,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? PROD_PUBLIC.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_CLERK_SIGN_IN_URL:
      process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL ?? PROD_PUBLIC.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
    NEXT_PUBLIC_CLERK_SIGN_UP_URL:
      process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL ?? PROD_PUBLIC.NEXT_PUBLIC_CLERK_SIGN_UP_URL,
  },
  // Inbox and Triage became Sort, and Search moved inside Kept. Old
  // bookmarks, home-screen links and muscle memory still land somewhere.
  // Temporary (307) so a browser never caches them for good. The query string
  // carries over, so /search?q=x opens Kept already searching for x.
  async redirects() {
    return [
      { source: "/inbox", destination: "/sort", permanent: false },
      { source: "/triage", destination: "/sort", permanent: false },
      { source: "/search", destination: "/kept", permanent: false },
    ];
  },
};

export default nextConfig;
