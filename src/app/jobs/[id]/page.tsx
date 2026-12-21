import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { JobForm } from "@/components/JobForm";
import { AddMemberForm } from "@/components/AddMemberForm";
import { FileUpload } from "@/components/FileUpload";
import { requireUser } from "@/lib/session";
import {
  BIDDING_LABELS,
  COST_APPROVAL_LABELS,
  FILE_KIND_LABELS,
  ROLES,
  ROLE_LABELS,
  STATUS_LABELS,
  canDeleteJob,
  canEditJob,
  describeAudit,
  formatBytes,
  formatDateTime,
  formatMoney,
  personName,
  uploadableKinds,
} from "@/lib/domain";
import type { AuditRow, JobFileRow, JobMemberRow, JobRow, ProfileRow } from "@/lib/database.types";
import { changeMemberRole, deleteFile, deleteJob, removeMember, updateJob } from "../actions";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

const ERRORS: Record<string, string> = {
  delete: "The job couldn't be deleted.",
  team: "That team change wasn't allowed. A job needs at least one producer.",
  file: "That file couldn't be deleted.",
};

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const { supabase, profile } = await requireUser();

  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const [{ data: membersData }, { data: filesData }, { data: auditData }] = await Promise.all([
    supabase.from("job_members").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_files").select("*").eq("job_id", id).order("created_at", { ascending: false }),
    supabase.from("audit_log").select("*").eq("job_id", id).order("created_at", { ascending: false }).limit(30),
  ]);
  const members = (membersData ?? []) as JobMemberRow[];
  const files = (filesData ?? []) as JobFileRow[];
  const audit = (auditData ?? []) as AuditRow[];

  // Names for team, uploads and activity.
  const ids = new Set<string>();
  members.forEach((m) => ids.add(m.user_id));
  files.forEach((f) => f.uploaded_by && ids.add(f.uploaded_by));
  audit.forEach((a) => {
    if (a.actor) ids.add(a.actor);
    const uid = (a.details as Record<string, unknown>)?.user_id;
    if (typeof uid === "string") ids.add(uid);
  });
  const { data: peopleData } = ids.size
    ? await supabase.from("profiles").select("*").in("id", [...ids])
    : { data: [] };
  const people = new Map(((peopleData ?? []) as ProfileRow[]).map((p) => [p.id, p]));
  const names = Object.fromEntries([...people].map(([k, p]) => [k, personName(p)]));

  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const viewer = { role: myRole, isAdmin: profile.is_admin };
  const editable = canEditJob(viewer);
  const kinds = uploadableKinds(viewer);

  return (
    <AppShell profile={profile}>
      <div className="stack-lg">
        <div className="stack" style={{ gap: 6 }}>
          <Link href="/jobs" className="muted small">← Jobs</Link>
          <div className="spread">
            <h1>{job.title}</h1>
            <span className={`status ${job.status}`}>{STATUS_LABELS[job.status]}</span>
          </div>
          <p className="muted">
            {[job.job_number, job.client, job.campaign].filter(Boolean).join(" · ") || "No job number yet"}
          </p>
        </div>

        {error && ERRORS[error] && <p className="notice error" role="alert">{ERRORS[error]}</p>}

        <section className="section">
          <dl className="facts">
            <div><dt>Budget target (net)</dt><dd>{formatMoney(job.budget_target_net, job.currency)}</dd></div>
            <div><dt>Bidding</dt><dd>{BIDDING_LABELS[job.bidding_mode]}</dd></div>
            <div><dt>Cost approval</dt><dd>{COST_APPROVAL_LABELS[job.cost_approval]}</dd></div>
            <div><dt>Your role</dt><dd>{myRole ? ROLE_LABELS[myRole] : profile.is_admin ? "Head of Production" : "–"}</dd></div>
          </dl>
        </section>

        <section className="section">
          <div className="section-head">
            <h2>Files</h2>
            <span className="muted small">{files.length} {files.length === 1 ? "file" : "files"}</span>
          </div>
          <div className="stack">
            {files.length === 0 ? (
              <div className="empty">No files yet. Briefs, scripts, bids and treatments go here.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Name</th><th>Type</th><th>Uploaded</th><th className="num">Size</th><th /></tr>
                  </thead>
                  <tbody>
                    {files.map((f) => (
                      <tr key={f.id}>
                        <td><a href={`/jobs/${job.id}/files/${f.id}`}>{f.name}</a></td>
                        <td><span className="tag">{FILE_KIND_LABELS[f.kind]}</span></td>
                        <td className="muted small">
                          {formatDateTime(f.created_at)}
                          {f.uploaded_by && <> · {names[f.uploaded_by] ?? "Someone"}</>}
                        </td>
                        <td className="num muted">{formatBytes(f.size_bytes)}</td>
                        <td className="num">
                          {editable && (
                            <form action={deleteFile}>
                              <input type="hidden" name="file_id" value={f.id} />
                              <input type="hidden" name="job_id" value={job.id} />
                              <button type="submit" className="ghost" aria-label={`Delete ${f.name}`}>Delete</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {kinds.length > 0 && <FileUpload jobId={job.id} kinds={kinds} />}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <h2>Team</h2>
            <span className="muted small">{members.length} {members.length === 1 ? "person" : "people"}</span>
          </div>
          <div className="stack">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Name</th><th>Role</th><th /></tr></thead>
                <tbody>
                  {members.map((m) => {
                    const p = people.get(m.user_id);
                    return (
                      <tr key={m.user_id}>
                        <td>
                          {personName(p)}
                          {p?.full_name && <div className="muted small">{p.email}</div>}
                        </td>
                        <td>
                          {editable ? (
                            <form action={changeMemberRole} className="row">
                              <input type="hidden" name="job_id" value={job.id} />
                              <input type="hidden" name="user_id" value={m.user_id} />
                              <select name="role" defaultValue={m.role} aria-label="Role" style={{ width: "auto" }}>
                                {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                              </select>
                              <button type="submit" className="secondary">Save</button>
                            </form>
                          ) : (
                            ROLE_LABELS[m.role]
                          )}
                        </td>
                        <td className="num">
                          {editable && (
                            <form action={removeMember}>
                              <input type="hidden" name="job_id" value={job.id} />
                              <input type="hidden" name="user_id" value={m.user_id} />
                              <button type="submit" className="ghost">Remove</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {editable && <AddMemberForm jobId={job.id} />}
          </div>
        </section>

        <section className="section">
          <div className="section-head"><h2>Job details</h2></div>
          <JobForm action={updateJob} job={job} submitLabel="Save changes" readOnly={!editable} />
        </section>

        <section className="section">
          <div className="section-head"><h2>Activity</h2></div>
          {audit.length === 0 ? (
            <p className="muted">Nothing yet.</p>
          ) : (
            <ul className="activity">
              {audit.map((a) => (
                <li key={a.id}>
                  <time dateTime={a.created_at}>{formatDateTime(a.created_at)}</time>
                  {a.actor ? names[a.actor] ?? "Someone" : "System"} {describeAudit(a, names)}
                </li>
              ))}
            </ul>
          )}
        </section>

        {canDeleteJob(viewer) && (
          <details>
            <summary>Delete this job</summary>
            <form action={deleteJob} className="row" style={{ marginTop: 12 }}>
              <input type="hidden" name="id" value={job.id} />
              <p className="muted small">Deletes the job, its team and its files. The activity log keeps a record.</p>
              <button type="submit" className="danger">Delete job</button>
            </form>
          </details>
        )}
      </div>
    </AppShell>
  );
}
