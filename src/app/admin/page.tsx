import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase, KeyRound, PencilLine, Trash2, UserPlus, Users } from "lucide-react";
import { Accordion, Section } from "@/components/Section";
import { AllowForm, PersonForm } from "@/components/AdminForms";
import { AutoSelect } from "@/components/AutoSelect";
import { requireUser } from "@/lib/session";
import { ACCESS_LABELS, STATUSES, STATUS_LABELS, accessOf, formatDateTime } from "@/lib/domain";
import type { JobRow, PersonRow, ProfileRow } from "@/lib/database.types";
import { deletePerson, disallowSignIn, setAdmin, setJobStatus } from "./actions";

export const instant = false;

export default async function AdminPage() {
  const { supabase, profile } = await requireUser();
  if (!profile.is_admin) notFound();

  const [{ data: pData }, { data: prData }, { data: aData }, { data: jData }] = await Promise.all([
    supabase.from("people").select("*").order("full_name", { nullsFirst: false }).limit(2000),
    supabase.from("profiles").select("*"),
    supabase.rpc("admin_sign_in_list"),
    supabase.from("jobs").select("*").order("updated_at", { ascending: false }).limit(500),
  ]);
  const people = (pData ?? []) as PersonRow[];
  const profiles = new Map(((prData ?? []) as ProfileRow[]).map((p) => [p.id, p]));
  const allowed = (aData ?? []) as { kind: "domain" | "email"; value: string; note: string | null }[];
  const jobs = (jData ?? []) as JobRow[];
  const domains = allowed.filter((a) => a.kind === "domain").map((a) => a.value);
  const canSignIn = (email: string) =>
    domains.includes(email.split("@")[1] ?? "") || allowed.some((a) => a.kind === "email" && a.value === email);

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Admin</h1>
        <p className="muted">People, who may sign in, and every job.</p>
      </div>

      <nav className="row filter-row" aria-label="Admin sections">
        <a className="tag" href="#people">People ({people.length})</a>
        <a className="tag" href="#sign-in">Who can sign in</a>
        <a className="tag" href="#jobs">All jobs ({jobs.length})</a>
      </nav>

      <Section id="people" icon={Users} title="People" description="Everyone you add here can be picked for any job's team.">
        <div className="section-body">
          <ul className="people">
            {people.map((p) => {
              const account = p.user_id ? profiles.get(p.user_id) : undefined;
              const label = p.full_name || p.email;
              return (
                <li key={p.id} className="person admin-person">
                  <span className="avatar" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>
                  <span className="person-name">
                    <strong>{label}</strong>
                    <span>{[p.full_name ? p.email : null, p.title, p.company].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="faint small">
                    {account ? "Signed in" : canSignIn(p.email) ? "Not signed in yet" : <span className="warn-text">Can’t sign in yet</span>}
                  </span>
                  {account ? (
                    <form action={setAdmin} className="row" style={{ gap: 6 }}>
                      <input type="hidden" name="user_id" value={account.id} />
                      <AutoSelect
                        name="access"
                        value={accessOf(account)}
                        label={`Access for ${label}`}
                        options={(["regular", "head", "admin"] as const).map((a) => ({ value: a, label: ACCESS_LABELS[a] }))}
                      />
                    </form>
                  ) : <span />}
                  <div className="person-edit">
                    <Accordion icon={PencilLine} title="Edit">
                      <PersonForm
                        defaults={{ id: p.id, full_name: p.full_name ?? "", title: p.title ?? "", company: p.company ?? "", phone: p.phone ?? "" }}
                      />
                      {!account && (
                        <form action={deletePerson} className="row" style={{ marginTop: 12 }}>
                          <input type="hidden" name="id" value={p.id} />
                          <button type="submit" className="quiet danger"><Trash2 size={14} aria-hidden="true" /> Remove from the list</button>
                        </form>
                      )}
                    </Accordion>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="inset">
            <Accordion icon={UserPlus} title="Add a person" summary="Name, title, company">
              <PersonForm />
            </Accordion>
          </div>
        </div>
      </Section>

      <Section id="sign-in" icon={KeyRound} title="Who can sign in" description="Whole email domains, plus single addresses for freelancers and partners.">
        <div className="section-body">
          <ul className="file-list">
            {allowed.map((a) => (
              <li key={`${a.kind}-${a.value}`} className="file-row">
                <span className="file-name">
                  <span className="tag">{a.kind === "domain" ? "Everyone at" : "Address"}</span>
                  <strong style={{ fontWeight: 500 }}>{a.value}</strong>
                  {a.note && <span className="faint small">{a.note}</span>}
                </span>
                <span />
                <form action={disallowSignIn}>
                  <input type="hidden" name="value" value={a.value} />
                  <button type="submit" className="quiet danger" aria-label={`Remove ${a.value}`}>Remove</button>
                </form>
              </li>
            ))}
          </ul>
          <div className="inset">
            <AllowForm />
          </div>
        </div>
      </Section>

      <Section id="jobs" icon={Briefcase} title="All jobs" description="Change a status here without opening the job.">
        <div className="section-body">
          <div className="table-wrap">
            <table className="compare admin-jobs">
              <thead>
                <tr><th>Job</th><th>Client</th><th>Status</th><th>Last change</th></tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}`}>{j.title}</Link>
                      <div className="faint small">{j.job_number}</div>
                    </td>
                    <td>{j.client ?? "–"}</td>
                    <td>
                      <form action={setJobStatus}>
                        <input type="hidden" name="job_id" value={j.id} />
                        <AutoSelect
                          name="status"
                          value={j.status}
                          label={`Status of ${j.title}`}
                          options={STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
                        />
                      </form>
                    </td>
                    <td className="faint">{formatDateTime(j.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>
    </div>
  );
}
