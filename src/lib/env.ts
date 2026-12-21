// Public Supabase settings. Both are safe to ship to the browser:
// access is enforced by the database rules, not by keeping these secret.
// Never put a secret or service-role key in a NEXT_PUBLIC_ variable;
// next.config.ts refuses to build if one appears.
export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.local and fill them in.",
    );
  }
  return { url, key };
}

export const isProduction = process.env.NODE_ENV === "production";

// The app's public address. In production it must be set and use HTTPS,
// because sign-in links are built from it.
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) {
    if (isProduction) throw new Error("NEXT_PUBLIC_SITE_URL must be set in production.");
    return "http://localhost:3000";
  }
  const url = raw.replace(/\/$/, "");
  if (isProduction && !url.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
    throw new Error("NEXT_PUBLIC_SITE_URL must use https:// in production.");
  }
  return url;
}

// Session cookies: not readable by page scripts, HTTPS-only in
// production, and not sent on cross-site form posts.
export function authCookieOptions() {
  const secure = siteUrl().startsWith("https://");
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
}
