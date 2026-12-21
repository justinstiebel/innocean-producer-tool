import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/domain";

// Where Microsoft and email sign-in links land.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }

  // A blocked address arrives here too ("not allowed to sign in").
  const blocked = (searchParams.get("error_description") ?? "").toLowerCase().includes("not allowed");
  return NextResponse.redirect(`${origin}/login?error=${blocked ? "no-profile" : "callback"}`);
}
