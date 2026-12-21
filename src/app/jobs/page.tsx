import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/session";
import { STATUS_LABELS, formatMoney, ROLE_LABELS } from "@/lib/domain";
import type { JobRole, JobRow } from "@/lib/database.types";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

export default async function JobsPage() {
  const { supabase, profile } = await requireUser();

  const [{ data: jobs, error }, { data: memberships }] = await Promise.all([
    supabase.from("jobs").select("*").order("updated_at", { ascending: false }),
    supabase.from("job_members").select("job_id, role").eq("user_id", profile.id),
  ]);

  const roleByJob = new Map((memberships ?? []).map((m) => [m.job_id, m.role as JobRole]));
  const rows = (jobs ?? []) as JobRow[];

  return (
    <AppShell profile={profile}>
      <div className="stack-lg">
        <div className="spread">
          <div className="stack" style={{ gap: 4 }}>
            <h1>Jobs</h1>
            <p className="muted">
              {profile.is_admin ? "Every job at INNOCEAN." : "Jobs you’re on."}
            </p>
          </div>
          <Link href="/jobs/new" className="button">New job</Link>
        </div>

        {error && <p className="notice error">Couldn’t load jobs: {error.message}</p>}

        {rows.length === 0 ? (
          <div className="empty">
            No jobs yet. <Link href="/jobs/new">Create the first one</Link>.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Client</th>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Your role</th>
                  <th className="num">Budget target (net)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/jobs/${job.id}`}>{job.title}</Link>
                      {job.job_number && <div className="muted small">{job.job_number}</div>}
                    </td>
                    <td>{job.client ?? <span className="muted">–</span>}</td>
                    <td>{job.campaign ?? <span className="muted">–</span>}</td>
                    <td><span className={`status ${job.status}`}>{STATUS_LABELS[job.status]}</span></td>
                    <td className="muted">{roleByJob.has(job.id) ? ROLE_LABELS[roleByJob.get(job.id)!] : "Overview"}</td>
                    <td className="num">{formatMoney(job.budget_target_net, job.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
