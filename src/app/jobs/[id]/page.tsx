import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, FileText, History, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { JobForm } from "@/components/JobForm";
import { AddMemberForm } from "@/components/AddMemberForm";
import { FileUpload } from "@/components/FileUpload";
import { Accordion, Section } from "@/components/Section";
import { RoleSelect } from "@/components/RoleSelect";
import { requireUser } from "@/lib/session";
import {
  BIDDING_LABELS,
  COST_APPROVAL_LABELS,
  FILE_KIND_LABELS,
  FILE_STAGES,
  ROLE_LABELS,
  STATUS_LABELS,
  canDeleteJob,
  canEditJob,
  describeAudit,
  formatBytes,
  formatDateTime,
  formatMoney,
  initials,
  nextStep,
  personName,
  uploadableKinds,
} from "@/lib/domain";
import type { AuditRow, BriefKind, JobFileRow, JobInviteRow, JobMemberRow, JobRow, PersonRow, ProfileRow } from "@/lib/database.types";
import { changeMemberRole, deleteFile, deleteJob, removeInvite, removeMember, updateJob } from "../actions";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

const ERRORS: Record<string, string> = {
  delete: "The job couldn’t be deleted.",
  team: "That team change wasn’t allowed. A job needs at least one producer.",
  file: "That file couldn’t be deleted.",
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

  const [
    { data: membersData },
    { data: filesData },
    { data: auditData },
    { data: briefData },
    { count: bidCount },
    { data: inviteData },
    { data: directoryData },
  ] = await Promise.all([
    supabase.from("job_members").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_files").select("*").eq("job_id", id).order("created_at", { ascending: false }),
    supabase.from("audit_log").select("*").eq("job_id", id).order("created_at", { ascending: false }).limit(30),
    supabase.from("briefs").select("kind").eq("job_id", id),
    supabase.from("bids").select("id", { count: "exact", head: true }).eq("job_id", id),
    supabase.from("job_invites").select("*").eq("job_id", id).order("created_at"),
    supabase.from("people").select("*").order("full_name").limit(1000),
  ]);
  const directoryRows = (directoryData ?? []) as PersonRow[];
  const personById = new Map(directoryRows.map((p) => [p.id, p]));
  const invites = ((inviteData ?? []) as JobInviteRow[]).map((i) => ({ ...i, person: personById.get(i.person_id) }));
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
  // Names saved in the people list fill in for accounts without one.
  const savedName = new Map(directoryRows.filter((d) => d.user_id && d.full_name).map((d) => [d.user_id!, d.full_name!]));
  const people = new Map(
    ((peopleData ?? []) as ProfileRow[]).map((p) => [p.id, p.full_name ? p : { ...p, full_name: savedName.get(p.id) ?? null }]),
  );
  const names = Object.fromEntries([...people].map(([k, p]) => [k, personName(p)]));

  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const viewer = { role: myRole, isAdmin: profile.is_admin };
  const editable = canEditJob(viewer);
  const kinds = uploadableKinds(viewer);
  const step = nextStep({ jobId: job.id, canEdit: editable, teamSize: members.length, kinds: files.map((f) => f.kind),
    briefs: ((briefData ?? []) as { kind: BriefKind }[]).map((b) => b.kind),
    bids: bidCount ?? 0,
  });
  const meta = [job.job_number, job.client, job.campaign].filter(Boolean) as string[];

  return (
    <>
      <div className="stack-lg">
        {/* 1. Where the job stands */}
        <div className="stack" id="overview" style={{ scrollMarginTop: 72 }}>
          <div className="page-head">
            <div className="spread">
              <h1>{job.title}</h1>
              <span className={`status ${job.status}`}>{STATUS_LABELS[job.status]}</span>
            </div>
            <div className="meta">
              {meta.length ? meta.map((m, i) => <span key={i} className={i ? "dot-sep" : undefined}>{m}</span>) : <span>No job number yet</span>}
            </div>
          </div>

          {error && ERRORS[error] && <p className="notice error" role="alert">{ERRORS[error]}</p>}

          {step && (
            <div className="next-step">
              <span className="label">Next</span>
              <span className="muted" style={{ flex: 1 }}>{step.text}</span>
              <Link href={step.href}>
                {step.action}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          )}

          <div className="section-body">
            <dl className="facts">
              <div><dt>Budget target (net)</dt><dd>{formatMoney(job.budget_target_net, job.currency)}</dd></div>
              <div><dt>Bidding</dt><dd>{BIDDING_LABELS[job.bidding_mode]}</dd></div>
              <div><dt>Cost approval</dt><dd>{COST_APPROVAL_LABELS[job.cost_approval]}</dd></div>
              <div><dt>Your role</dt><dd>{myRole ? ROLE_LABELS[myRole] : profile.is_admin ? "Head of Production" : "–"}</dd></div>
            </dl>
          </div>
        </div>

        {/* 2. Who works on it */}
        <Section
          id="team"
          icon={Users}
          title="Team"
          description={editable ? "Who can see this job, and what they can do." : "Who works on this job."}
          aside={<span className="faint small">{members.length + invites.length} {members.length + invites.length === 1 ? "person" : "people"}</span>}
        >
          <div className="section-body">
            <ul className="people">
              {members.map((m) => {
                const p = people.get(m.user_id);
                return (
                  <li key={m.user_id} className="person">
                    <span className="avatar" aria-hidden="true">{initials(p)}</span>
                    <span className="person-name">
                      <strong>{personName(p)}</strong>
                      {p?.full_name && <span>{p.email}</span>}
                    </span>
                    {editable ? (
                      <form action={changeMemberRole} className="row role-form" style={{ gap: 6, flexWrap: "nowrap" }}>
                        <input type="hidden" name="job_id" value={job.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <RoleSelect role={m.role} label={`Role for ${personName(p)}`} />
                        <noscript><button type="submit" className="quiet">Save</button></noscript>
                      </form>
                    ) : (
                      <span className="tag">{ROLE_LABELS[m.role]}</span>
                    )}
                    {editable ? (
                      <form action={removeMember} className="remove-form">
                        <input type="hidden" name="job_id" value={job.id} />
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <button type="submit" className="quiet danger" aria-label={`Remove ${personName(p)}`}>Remove</button>
                      </form>
                    ) : <span />}
                  </li>
                );
              })}
              {invites.map((i) => {
                const label = i.person?.full_name || i.person?.email || "Invited person";
                return (
                  <li key={i.person_id} className="person invited">
                    <span className="avatar" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>
                    <span className="person-name">
                      <strong>{label}</strong>
                      <span>{i.person?.full_name ? `${i.person.email} · ` : ""}Hasn’t signed in yet</span>
                    </span>
                    <span className="tag">{ROLE_LABELS[i.role]}</span>
                    {editable ? (
                      <form action={removeInvite} className="remove-form">
                        <input type="hidden" name="job_id" value={job.id} />
                        <input type="hidden" name="person_id" value={i.person_id} />
                        <button type="submit" className="quiet danger" aria-label={`Remove ${label}`}>Remove</button>
                      </form>
                    ) : <span />}
                  </li>
                );
              })}
            </ul>
            {editable && (
              <div className="inset">
                <AddMemberForm
                  jobId={job.id}
                  directory={directoryRows
                    .filter((p) => !members.some((m) => m.user_id === p.user_id) && !invites.some((i) => i.person_id === p.id))
                    .map((p) => ({ email: p.email, name: p.full_name, title: p.title, company: p.company }))}
                />
              </div>
            )}
          </div>
        </Section>

        {/* 3. The material, grouped by stage of the job */}
        <Section
          id="files"
          icon={FileText}
          title="Files"
          description="Briefs first, then bids and treatments, then production paperwork."
          aside={<span className="faint small">{files.length} {files.length === 1 ? "file" : "files"}</span>}
        >
          <div className="section-body">
            {FILE_STAGES.map((stage) => {
              const inStage = files.filter((f) => stage.kinds.includes(f.kind));
              return (
                <div key={stage.key} className="file-group">
                  <div className="file-group-head">
                    <h3>{stage.title}</h3>
                    <span>{inStage.length ? `${inStage.length} ${inStage.length === 1 ? "file" : "files"}` : stage.hint}</span>
                  </div>
                  {inStage.length === 0 ? (
                    <p className="file-empty">Nothing here yet.</p>
                  ) : (
                    <ul className="file-list">
                      {inStage.map((f) => (
                        <li key={f.id} className="file-row">
                          <span className="file-name">
                            <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
                            <a href={`/jobs/${job.id}/files/${f.id}`}>{f.name}</a>
                            <span className="tag">{FILE_KIND_LABELS[f.kind]}</span>
                          </span>
                          <span className="file-meta">
                            {formatDateTime(f.created_at)}
                            {f.uploaded_by && <> · {names[f.uploaded_by] ?? "Someone"}</>}
                            {f.size_bytes != null && <> · {formatBytes(f.size_bytes)}</>}
                          </span>
                          {editable ? (
                            <form action={deleteFile}>
                              <input type="hidden" name="file_id" value={f.id} />
                              <input type="hidden" name="job_id" value={job.id} />
                              <button type="submit" className="quiet danger" aria-label={`Delete ${f.name}`}>Delete</button>
                            </form>
                          ) : <span />}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
            {kinds.length > 0 && (
              <div className="inset">
                <FileUpload jobId={job.id} kinds={kinds} />
              </div>
            )}
          </div>
        </Section>

        {/* 4. Folded: settings, history, rare actions */}
        <div className="accordion-stack">
          <Accordion
            id="details"
            icon={SlidersHorizontal}
            title="Job details"
            summary={editable ? "Title, client, budget, status, notes" : "Read only"}
          >
            <JobForm action={updateJob} job={job} submitLabel="Save changes" winLabel="Lock it in" mode="edit" readOnly={!editable} />
          </Accordion>

          <Accordion
            id="activity"
            icon={History}
            title="Activity"
            summary={audit[0] ? `Last: ${formatDateTime(audit[0].created_at)}` : "Nothing yet"}
          >
            {audit.length === 0 ? (
              <p className="muted">Nothing yet.</p>
            ) : (
              <ul className="activity">
                {audit.map((a) => (
                  <li key={a.id}>
                    <time dateTime={a.created_at}>{formatDateTime(a.created_at)}</time>
                    <span>
                      <strong style={{ fontWeight: 500 }}>{a.actor ? names[a.actor] ?? "Someone" : "System"}</strong>{" "}
                      {describeAudit(a, names)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Accordion>

          {canDeleteJob(viewer) && (
            <Accordion id="delete" icon={Trash2} title="Delete this job" summary="Only Head of Production">
              <form action={deleteJob} className="spread">
                <input type="hidden" name="id" value={job.id} />
                <p className="muted small" style={{ maxWidth: 440 }}>
                  Deletes the job, its team and its files. The activity log keeps a record.
                </p>
                <button type="submit" className="danger">
                  <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  Delete job
                </button>
              </form>
            </Accordion>
          )}
        </div>
      </div>
    </>
  );
}

