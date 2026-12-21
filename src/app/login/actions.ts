"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { emailSchema, safeNextPath } from "@/lib/domain";
import { siteUrl } from "@/lib/session";

export type LoginState = { error?: string; sent?: string };

function callbackUrl(next: string) {
  return `${siteUrl()}/auth/callback?next=${encodeURIComponent(safeNextPath(next))}`;
}

export async function signInWithMicrosoft(formData: FormData) {
  const next = String(formData.get("next") ?? "/jobs");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "azure",
    options: { redirectTo: callbackUrl(next), scopes: "email" },
  });
  if (error || !data.url) redirect("/login?error=microsoft");
  redirect(data.url);
}

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address." };
  const next = String(formData.get("next") ?? "/jobs");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { emailRedirectTo: callbackUrl(next) },
  });

  // Same answer whether or not the address is allowed, so the form
  // doesn't reveal who has access.
  if (error?.status === 429) {
    return { error: "Too many links requested. Try again in a minute." };
  }
  return { sent: parsed.data };
}
