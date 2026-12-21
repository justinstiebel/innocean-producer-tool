import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// Browser client for one job only: sending a file to a signed upload
// link the server has issued. It holds no session; the sign-in cookie
// is HttpOnly and never reaches page scripts.
export function createUploadClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}
