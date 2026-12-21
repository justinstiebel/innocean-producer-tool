import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";

// Signs out everywhere: every session of this person is revoked, not
// only this browser's. The proxy has already checked the request
// comes from this site.
export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "global" });
  const res = NextResponse.redirect(`${siteUrl()}/login`, { status: 303 });
  res.headers.set("Clear-Site-Data", '"cache", "storage"');
  return res;
}
