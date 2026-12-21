// Security headers for every response. Used by next.config.ts.
//
// The CSP allows inline scripts because Cache Components (partial
// prerendering) serves a prebuilt shell that can't carry a per-request
// nonce. Everything else is locked to this site, plus Supabase for
// direct file uploads. React escapes all text, so 'unsafe-inline' is a
// second line of defence, not the first.

// production: no dev-only allowances. https: the site is served over HTTPS
// (HSTS and upgrade-insecure-requests only make sense then).
type Opts = { production: boolean; https?: boolean; supabaseUrl?: string };

export function cspHeader({ production, https = production, supabaseUrl }: Opts): string {
  const supabase = supabaseUrl ? new URL(supabaseUrl).origin : "";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${supabase ? ` ${supabase}` : ""}${production ? "" : " ws: wss:"}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ];
  if (https) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

export function securityHeaders(opts: Opts): { key: string; value: string }[] {
  const headers = [
    { key: "Content-Security-Policy", value: cspHeader(opts) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "X-DNS-Prefetch-Control", value: "off" },
  ];
  if (opts.https ?? opts.production) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" });
  }
  return headers;
}

// Where a plain-HTTP request should be sent instead, or null. Only acts
// when the site's configured address is HTTPS, so local runs are left alone.
export function httpsRedirectTarget(url: string, forwardedProto: string | null, site: string): string | null {
  if (!site.startsWith("https://") || forwardedProto !== "http") return null;
  const u = new URL(url);
  u.protocol = "https:";
  u.port = "";
  return u.toString();
}
