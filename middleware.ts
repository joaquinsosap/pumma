import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { nextPath } from "@/lib/auth/next-path";

// Reachable without a session. Everything else redirects to /login.
const PUBLIC_PATHS = ["/login", "/register"];

/** Open signed in or not, each by its exact address: the pages a link opens, into a project or into an account, and what each asks about its link. */
const OPEN_PATHS = [
  "/join",
  "/api/shared/invite",
  "/welcome",
  "/api/account/link",
  // Where a helper sends a picture. It has no cookie: the key it holds is checked there.
  "/api/improvements/pictures",
  // A phone's share. It has no cookie either: its own code is checked there.
  "/api/share",
  "/api/share/place",
  // What an Android phone hands over. It reads and saves nothing, and sends it on to the page that asks.
  "/share/take",
];

/**
 * Where anonymous visitors at "/" go. Self-hosted installs leave this unset
 * (straight to /login). A hosted deployment can point it at a marketing site —
 * same-origin paths (e.g. "/landing" routed to another service by the reverse
 * proxy) or a full URL both work.
 */
const marketingHome = () => process.env.MARKETING_HOME;

/**
 * Optimistic auth gate: fast cookie-presence check only (no DB) — real session
 * validation happens in requireUserId() on every page/action. Memory-mode demo
 * runs without auth entirely.
 */
export function middleware(request: NextRequest) {
  if (process.env.DATA_SOURCE !== "mongodb") return NextResponse.next();

  const { pathname } = request.nextUrl;
  const hasSession = !!getSessionCookie(request);

  if (pathname === "/" && !hasSession) {
    const home = marketingHome() ?? "/login";
    return NextResponse.redirect(new URL(home, request.url));
  }

  if (OPEN_PATHS.includes(pathname)) return NextResponse.next();

  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    if (hasSession) {
      // Signed-in users skip the auth pages — except an authenticated "buy
      // hosted" click, which continues to the hosted checkout (proxy-routed),
      // and one on their way back to an invite. The browser carries the link's
      // "#" part over by itself.
      const dest =
        nextPath(request.nextUrl.searchParams.get("next")) ??
        (request.nextUrl.searchParams.get("plan") === "hosted" &&
        marketingHome()
          ? "/checkout/start"
          : "/");
      return NextResponse.redirect(new URL(dest, request.url));
    }
    return NextResponse.next();
  }

  if (!hasSession) {
    const login = new URL("/login", request.url);
    // What a phone handed over is in the "#" part, which the browser carries along, there and back.
    if (pathname === "/share") login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  // Protect everything except auth endpoints, health, and static assets
  // (`.*\\..*` = any path with a file extension, i.e. public/ files).
  //
  // api/mcp is excluded because this gate answers a missing cookie with a
  // redirect to /login, and MCP clients authenticate with a bearer token and
  // have no cookie to present. Left in, every MCP request would be answered
  // with an HTML login page: a 200, with a body no JSON-RPC client can parse,
  // and no hint anywhere that authentication was the problem. The endpoint
  // does its own, stricter check (requireMcpAuth verifies signature, issuer,
  // audience and expiry), so this exclusion removes a redirect rather than a
  // protection.
  //
  // .well-known/* is public by specification: discovery is what a client reads
  // BEFORE it has any token. It is excluded by the `.*\\..*` rule already
  // (the dot in ".well-known"), and named here so that staying reachable is a
  // decision rather than a side effect of a pattern about file extensions.
  matcher: [
    "/((?!api/auth|api/mcp|api/health|\\.well-known|_next/static|_next/image|.*\\..*).*)",
  ],
};
