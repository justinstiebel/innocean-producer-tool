import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/domain";
import { siteUrl } from "@/lib/env";
import { fingerprint, logSecurityEvent } from "@/lib/security-log";

// Where Microsoft and email sign-in links land. Redirects are built from
// the configured site address, never from the request's Host header.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const base = siteUrl();
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code && code.length <= 512) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${base}${next}`);
  }

  // Email links that carry a token hash work in any browser, not only the
  // one that asked for the link (mail apps often open a different one).
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  if (tokenHash && tokenHash.length <= 512 && (type === "email" || type === "magiclink")) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(`${base}${next}`);
  }

  // A blocked address arrives here too ("not allowed to sign in").
  const blocked = (searchParams.get("error_description") ?? "").toLowerCase().includes("not allowed");
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  logSecurityEvent(blocked ? "auth.blocked_address" : "auth.callback_failed", {
    ip: fingerprint(ip),
    error: searchParams.get("error") ?? (code ? "exchange_failed" : tokenHash ? "verify_failed" : "no_code"),
  });
  return NextResponse.redirect(`${base}/login?error=${blocked ? "no-profile" : "callback"}`);
}
