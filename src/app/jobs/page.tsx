import Link from "next/link";
import { Briefcase, ChevronRight, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/session";
import { STATUS_LABELS, formatMoney } from "@/lib/domain";
import type { JobRow } from "@/lib/database.types";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

export default async function JobsPage() {
  const { supabase, profile } = await requireUser();
  const { data: jobs, error } = await supabase.from("jobs").select("*").order("updated_at", { ascending: false });
  const rows = (jobs ?? []) as JobRow[];

  return (
    <AppShell profile={profile} crumbs={[{ label: "Jobs" }]}>
      <div className="stack-lg">
        <div className="spread">
          <div className="page-head">
            <h1>Jobs</h1>
            <p className="muted">{profile.is_admin ? "Every job at INNOCEAN, most recent first." : "Jobs you’re on, most recent first."}</p>
          </div>
          {rows.length > 0 && (
            <Link href="/jobs/new" className="button">
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              New job
            </Link>
          )}
        </div>

        {error && <p className="notice error">Couldn’t load jobs: {error.message}</p>}

        {rows.length === 0 ? (
          <div className="empty">
            <Briefcase size={24} strokeWidth={1.5} aria-hidden="true" />
            <div className="stack-sm">
              <strong style={{ color: "var(--text)" }}>No jobs yet</strong>
              <span>Create a job to collect its briefs, bids and team in one place.</span>
            </div>
            <Link href="/jobs/new" className="button">
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              New job
            </Link>
          </div>
        ) : (
          <ul className="job-list">
            {rows.map((job) => (
              <li key={job.id}>
                <Link href={`/jobs/${job.id}`} className="job-link">
                  <div style={{ minWidth: 0 }}>
                    <div className="title">{job.title}</div>
                    <div className="sub">
                      {[job.job_number, job.client, job.campaign].filter(Boolean).join(" · ") || "No job number yet"}
                    </div>
                  </div>
                  <span className={`status ${job.status}`}>{STATUS_LABELS[job.status]}</span>
                  <span className="money">{formatMoney(job.budget_target_net, job.currency)}</span>
                  <ChevronRight size={16} className="chev" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
