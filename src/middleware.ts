import { NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { SHARE_PARAMS } from "@/lib/share";

// MCP requests carry no Clerk session — they authenticate via a shared secret
// instead (see src/app/[token]/mcp/route.ts + convex/entries.ts mcp* functions).
//
// /offline must be public: the service worker precaches it, and registration
// happens on /sign-in too. Protected, cache.addAll would follow Clerk's
// redirect and store the sign-in page under the /offline key for the life of
// the cache.
const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/(.*)/mcp", "/offline"]);

// Read by public/sw.js: "/" is the cached offline shell, and it must only ever
// hold Record — never the signed-out landing page.
const LANDING_HEADER = "x-loose-change-landing";

// A share or home-screen shortcut still means "capture this", so signed out it
// goes through sign-in (which carries the query string back) rather than
// stranding the shared text on the landing page.
const CAPTURE_PARAMS = [...Object.values(SHARE_PARAMS), "mode"];

const middleware = clerkMiddleware(async (auth, req) => {
  if (isPublicRoute(req)) return;

  if (req.nextUrl.pathname === "/") {
    const { userId, redirectToSignIn } = await auth();
    if (userId) return;
    if (CAPTURE_PARAMS.some((p) => req.nextUrl.searchParams.has(p))) return redirectToSignIn();

    const response = NextResponse.next();
    response.headers.set(LANDING_HEADER, "1");
    return response;
  }

  await auth.protect();
});

export default middleware;

export const config = {
  matcher: [
    "/((?!_next|.*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
