import { notFound } from "next/navigation";
import Link from "next/link";
import { Shuffle, UserPlus, Users } from "lucide-react";
import { AddMemberForm } from "@/components/AddMemberForm";
import { Section } from "@/components/Section";
import { RoleSelect } from "@/components/RoleSelect";
import { whatIfHref } from "@/lib/what-if/areas";
import { requireUser } from "@/lib/session";
import { ROLE_HINTS, ROLE_LABELS, ROLES, canEditJob, initials, personName, seesAllJobs } from "@/lib/domain";
import type { JobInviteRow, JobMemberRow, JobRow, PersonRow, ProfileRow } from "@/lib/database.types";
import { changeMemberRole, removeInvite, removeMember } from "../../actions";

export const instant = false;

export default async function TeamPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: mData }, { data: iData }, { data: dData }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_members").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_invites").select("*").eq("job_id", id).order("created_at"),
    supabase.from("people").select("*").order("full_name").limit(1000),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const members = (mData ?? []) as JobMemberRow[];
  const directory = (dData ?? []) as PersonRow[];
  const personById = new Map(directory.map((p) => [p.id, p]));
  const invites = ((iData ?? []) as JobInviteRow[]).map((i) => ({ ...i, person: personById.get(i.person_id) }));

  const { data: pData } = members.length
    ? await supabase.from("profiles").select("*").in("id", members.map((m) => m.user_id))
    : { data: [] };
  const saved = new Map(directory.filter((d) => d.user_id).map((d) => [d.user_id!, d]));
  const people = new Map(
    ((pData ?? []) as ProfileRow[]).map((p) => [p.id, p.full_name ? p : { ...p, full_name: saved.get(p.id)?.full_name ?? null }]),
  );

  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const editable = canEditJob({ role: myRole, isAdmin: seesAllJobs(profile) });

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="spread">
          <h1>Team</h1>
          {seesAllJobs(profile) && (
            <Link className="button" href={whatIfHref(job.id, "team")}>
              <Shuffle size={16} strokeWidth={1.75} aria-hidden="true" />
              What if…
            </Link>
          )}
        </div>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">{members.length + invites.length} {members.length + invites.length === 1 ? "person" : "people"}</span>
        </div>
      </div>

      {error === "team" && <p className="notice error" role="alert">That team change wasn’t allowed. A job needs at least one producer.</p>}

      <Section id="team" icon={Users} title="Who works on this job" description={editable ? "Change a role and it saves straight away." : undefined}>
        <div className="section-body">
          <ul className="people">
            {members.map((m) => {
              const p = people.get(m.user_id);
              const title = saved.get(m.user_id)?.title;
              return (
                <li key={m.user_id} className="person">
                  <span className="avatar" aria-hidden="true">{initials(p)}</span>
                  <span className="person-name">
                    <strong>{personName(p)}</strong>
                    <span>{[p?.full_name ? p.email : null, title].filter(Boolean).join(" · ")}</span>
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
        </div>
      </Section>

      {editable && (
        <Section id="add" icon={UserPlus} title="Add someone" description="Pick someone you’ve worked with, or type a new email address.">
          <div className="section-body padded">
            <AddMemberForm
              jobId={job.id}
              directory={directory
                .filter((p) => !members.some((m) => m.user_id === p.user_id) && !invites.some((i) => i.person_id === p.id))
                .map((p) => ({ email: p.email, name: p.full_name, title: p.title, company: p.company }))}
            />
          </div>
        </Section>
      )}

      <dl className="role-guide">
        {ROLES.map((r) => (
          <div key={r}><dt>{ROLE_LABELS[r]}</dt><dd>{ROLE_HINTS[r]}</dd></div>
        ))}
      </dl>
    </div>
  );
}
