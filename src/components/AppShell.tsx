import { aiEnabled } from "@/lib/ai";
import { personName } from "@/lib/domain";
import { requireUser } from "@/lib/session";
import { ShellFrame } from "./ShellFrame";
import type { JobStatus } from "@/lib/database.types";

// Page frame: side nav, top bar with search, content column, and the chat
// bar at the bottom. Used by layouts, so it stays on screen while the pages
// inside it change.
export async function AppShell({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireUser();
  // Jobs for the menu and breadcrumbs; the database only returns ones this person may see.
  const [{ data: jobs }, { data: mine }] = await Promise.all([
    supabase.from("jobs").select("id, title, job_number, client, status, currency").order("updated_at", { ascending: false }).limit(200),
    supabase.from("job_members").select("job_id").eq("user_id", profile.id).eq("role", "producer"),
  ]);
  const head = profile.is_admin || profile.is_head;
  const producing = new Set(((mine ?? []) as { job_id: string }[]).map((m) => m.job_id));
  const chatJobs = aiEnabled()
    ? ((jobs ?? []) as { id: string; status: JobStatus; currency: string }[])
        .filter((j) => head || producing.has(j.id))
        .map((j) => ({ id: j.id, status: j.status, currency: j.currency }))
    : [];

  return (
    <ShellFrame
      person={{ name: personName(profile), email: profile.email }}
      isAdmin={profile.is_admin}
      isHead={profile.is_head}
      jobs={(jobs ?? []).map(({ id, title, job_number, client }) => ({ id, title, job_number, client }))}
      chat={{ on: aiEnabled(), head, jobs: chatJobs }}
    >
      {children}
    </ShellFrame>
  );
}
