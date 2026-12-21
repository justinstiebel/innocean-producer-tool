import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { ProfileRow } from "@/lib/database.types";

// The signed-in person and a client acting as them. Sends signed-out
// visitors to the login page. Use at the top of every page and action.
// Cached per request, so the frame and the page share one lookup.
export const requireUser = cache(async function requireUser() {
  // Per-person data: always render at request time.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) redirect("/login?error=no-profile");
  return { supabase, profile: profile as ProfileRow };
});

export { siteUrl } from "@/lib/env";
