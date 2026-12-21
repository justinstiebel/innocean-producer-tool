import { AppShell } from "@/components/AppShell";
import { JobForm } from "@/components/JobForm";
import { requireUser } from "@/lib/session";
import { createJob } from "../actions";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

export default async function NewJobPage() {
  const { profile } = await requireUser();
  return (
    <AppShell profile={profile} crumbs={[{ label: "Jobs", href: "/jobs" }, { label: "New job" }]}>
      <div className="stack-lg" style={{ maxWidth: 640 }}>
        <div className="page-head">
          <h1>New job</h1>
          <p className="muted">Start with the basics. You’ll be the producer and can add the team next.</p>
        </div>
        <JobForm action={createJob} submitLabel="Create job" winLabel="Let’s make it" mode="create" />
      </div>
    </AppShell>
  );
}
