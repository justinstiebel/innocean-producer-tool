import { notFound } from "next/navigation";
import { Mail, PencilLine, Plus, Trash2, Users } from "lucide-react";
import { Accordion, Section } from "@/components/Section";
import { VendorForm } from "@/components/VendorForm";
import { deleteVendor } from "@/app/jobs/vendor-actions";
import { requireUser } from "@/lib/session";
import { canEditJob, seesAllJobs } from "@/lib/domain";
import { CONTENT_LABELS, CONTENT_TYPES, LEAD_STATUS_LABELS, VENDOR_STATUS_LABELS, type JobVendorRow } from "@/lib/vendors";
import type { JobRow } from "@/lib/database.types";

export const instant = false;

const STATUS_TONE: Record<JobVendorRow["status"], string> = { considering: "", invited: "tone-info", accepted: "tone-good", not_this_time: "tone-muted" };

// Who pitches and who leads the work, per kind of content. Filled as the job
// goes, mostly by telling the chat; nothing here is needed to open a job.
export default async function VendorsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();
  const [{ data: jobData }, { data: vendorData }, { data: me }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_vendors").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const vendors = (vendorData ?? []) as JobVendorRow[];
  const editable = canEditJob({ role: me?.role ?? null, isAdmin: seesAllJobs(profile) });
  const order = { accepted: 0, invited: 1, considering: 2, not_this_time: 3 } as const;
  const groups = CONTENT_TYPES.map((c) => ({ type: c, list: vendors.filter((v) => v.content_type === c).sort((a, b) => order[a.status] - order[b.status]) })).filter((g) => g.list.length);

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Vendors</h1>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">Who pitches, and the creative leads behind each kind of content. Tell the chat, or add them here.</span>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="muted">No vendors yet. Tell the chat who you are inviting, for example “Invite North Films for the film, Ida Nord directing”.</p>
      ) : (
        groups.map((g) => (
          <Section key={g.type} id={`vendors-${g.type}`} icon={Users} title={CONTENT_LABELS[g.type]} aside={<span className="faint small">{g.list.length}</span>}>
            <ul className="vendor-list">
              {g.list.map((v) => (
                <li key={v.id} className={`vendor${v.status === "not_this_time" ? " is-out" : ""}`}>
                  <div className="vendor-main">
                    <div className="spread">
                      <strong>{v.company}</strong>
                      <span className={`tag ${STATUS_TONE[v.status]}`}>{VENDOR_STATUS_LABELS[v.status]}</span>
                    </div>
                    {(v.contact_name || v.contact_email || v.contact_phone) && (
                      <p className="small muted vendor-contact">
                        {v.contact_name}
                        {v.contact_email && (
                          <a href={`mailto:${v.contact_email}`}><Mail size={12} aria-hidden="true" /> {v.contact_email}</a>
                        )}
                        {v.contact_phone && <span>{v.contact_phone}</span>}
                      </p>
                    )}
                    {v.leads.length > 0 && (
                      <ul className="lead-list">
                        {v.leads.map((l, i) => (
                          <li key={i} className={`lead lead-${l.status}`}>
                            <span className="faint">{l.role}</span> {l.name}
                            {l.status !== "proposed" && <span className="lead-status"> · {LEAD_STATUS_LABELS[l.status]}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {v.notes && <p className="small muted" style={{ margin: 0 }}>{v.notes}</p>}
                  </div>
                  {editable && (
                    <Accordion icon={PencilLine} title="Edit">
                      <div className="stack-sm">
                        <VendorForm jobId={job.id} vendor={v} />
                        <form action={deleteVendor}>
                          <input type="hidden" name="job_id" value={job.id} />
                          <input type="hidden" name="id" value={v.id} />
                          <button type="submit" className="quiet danger"><Trash2 size={14} aria-hidden="true" /> Remove {v.company}</button>
                        </form>
                      </div>
                    </Accordion>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        ))
      )}

      {editable && (
        <Accordion id="add-vendor" icon={Plus} title="Add a vendor yourself" summary="or tell the chat">
          <VendorForm jobId={job.id} />
        </Accordion>
      )}
    </div>
  );
}
