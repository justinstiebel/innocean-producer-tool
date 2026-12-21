import { personName } from "@/lib/domain";
import { requireUser } from "@/lib/session";
import { ShellFrame } from "./ShellFrame";

// Page frame: side nav, top bar with search, content column. Used by layouts,
// so it stays on screen while the pages inside it change.
export async function AppShell({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireUser();
  // Jobs for the menu and breadcrumbs; the database only returns ones this person may see.
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, job_number, client")
    .order("updated_at", { ascending: false })
    .limit(200);

  return (
    <ShellFrame person={{ name: personName(profile), email: profile.email }} isAdmin={profile.is_admin} isHead={profile.is_head} jobs={jobs ?? []}>
      {children}
    </ShellFrame>
  );
}
