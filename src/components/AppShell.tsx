import type { ProfileRow } from "@/lib/database.types";
import { personName } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import { ShellFrame, type Crumb } from "./ShellFrame";

// Page frame: side nav, top bar with search, content column.
export async function AppShell({
  profile,
  crumbs,
  jobId,
  children,
}: {
  profile: ProfileRow;
  crumbs: Crumb[];
  jobId?: string;
  children: React.ReactNode;
}) {
  // Jobs for the quick-actions menu; the database only returns ones this person may see.
  const supabase = await createClient();
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, job_number, client")
    .order("updated_at", { ascending: false })
    .limit(200);

  return (
    <ShellFrame
      person={{ name: personName(profile), email: profile.email }}
      isAdmin={profile.is_admin}
      crumbs={crumbs}
      jobId={jobId}
      jobs={jobs ?? []}
    >
      {children}
    </ShellFrame>
  );
}
