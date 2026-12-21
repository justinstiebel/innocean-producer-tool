"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { emailSchema, safeNextPath } from "@/lib/domain";
import { siteUrl } from "@/lib/env";
import { LIMITS, clientIp, hit } from "@/lib/rate-limit";
import { fingerprint, logSecurityEvent } from "@/lib/security-log";

export type LoginState = { error?: string; sent?: string };

const TOO_MANY = "Too many sign-in attempts. Try again in a few minutes.";

function callbackUrl(next: string) {
  return `${siteUrl()}/auth/callback?next=${encodeURIComponent(safeNextPath(next))}`;
}

function formText(formData: FormData, key: string, fallback: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v : fallback;
}

export async function signInWithMicrosoft(formData: FormData) {
  const ip = await clientIp();
  if (!hit(`signin-ip:${ip}`, LIMITS.signInPerIp.limit, LIMITS.signInPerIp.windowMs)) {
    logSecurityEvent("auth.rate_limited", { method: "microsoft", ip: fingerprint(ip) });
    redirect("/login?error=microsoft");
  }
  const next = formText(formData, "next", "/jobs");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "azure",
    options: { redirectTo: callbackUrl(next), scopes: "email" },
  });
  if (error || !data.url) redirect("/login?error=microsoft");
  redirect(data.url);
}

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = emailSchema.max(254).safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address." };
  const next = formText(formData, "next", "/jobs");

  const ip = await clientIp();
  const ipOk = hit(`signin-ip:${ip}`, LIMITS.signInPerIp.limit, LIMITS.signInPerIp.windowMs);
  const emailOk = hit(`magic:${parsed.data}`, LIMITS.magicLinkPerEmail.limit, LIMITS.magicLinkPerEmail.windowMs);
  if (!ipOk || !emailOk) {
    logSecurityEvent("auth.rate_limited", { method: "email", ip: fingerprint(ip), email: fingerprint(parsed.data) });
    return { error: TOO_MANY };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { emailRedirectTo: callbackUrl(next) },
  });

  // Same answer whether or not the address is allowed, so the form
  // doesn't reveal who has access.
  if (error?.status === 429) {
    logSecurityEvent("auth.rate_limited", { method: "email", source: "supabase", ip: fingerprint(ip) });
    return { error: TOO_MANY };
  }
  if (error) {
    logSecurityEvent("auth.blocked_address", { email: fingerprint(parsed.data), ip: fingerprint(ip), status: error.status });
  }
  return { sent: parsed.data };
}
