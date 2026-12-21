import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { JobForm } from "@/components/JobForm";
import { requireUser } from "@/lib/session";
import { createJob } from "../actions";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

export default async function NewJobPage() {
  const { profile } = await requireUser();
  return (
    <AppShell profile={profile}>
      <div className="stack-lg">
        <div className="stack" style={{ gap: 4 }}>
          <Link href="/jobs" className="muted small">← Jobs</Link>
          <h1>New job</h1>
          <p className="muted">You&apos;ll be the producer. Add the rest of the team on the next screen.</p>
        </div>
        <JobForm action={createJob} submitLabel="Create job" />
      </div>
    </AppShell>
  );
}
