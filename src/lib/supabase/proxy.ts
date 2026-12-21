import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, siteUrl, supabaseEnv } from "@/lib/env";
import { httpsRedirectTarget } from "@/lib/security-headers";

const PUBLIC_PATHS = ["/login", "/auth"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function securityLog(event: string, details: Record<string, unknown>) {
  console.warn(JSON.stringify({ security_event: event, at: new Date().toISOString(), ...details }));
}

// Runs before every request: forces HTTPS, refuses cross-site writes,
// refreshes the session cookie and sends signed-out visitors to login.
export async function updateSession(request: NextRequest) {
  // HTTPS only. Hosting platforms terminate TLS and pass the original
  // scheme in x-forwarded-proto.
  const secure = httpsRedirectTarget(request.url, request.headers.get("x-forwarded-proto"), siteUrl());
  if (secure) return NextResponse.redirect(secure, 308);

  // CSRF: a state-changing request must come from this site. Server
  // Actions check this too; this also covers route handlers.
  if (!SAFE_METHODS.has(request.method)) {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    let sameOrigin = false;
    if (origin) {
      try {
        sameOrigin = new URL(origin).host === host;
      } catch {
        sameOrigin = false;
      }
    } else {
      sameOrigin = site === "same-origin" || site === "none";
    }
    if (!sameOrigin) {
      securityLog("request.bad_origin", { path: request.nextUrl.pathname, method: request.method, origin });
      return new NextResponse("Forbidden", { status: 403 });
    }
  }

  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();

  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // Must run straight after creating the client: it validates the session.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  if (!signedIn && !isPublic) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = path === "/" ? "" : `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(login);
  }

  return response;
}
