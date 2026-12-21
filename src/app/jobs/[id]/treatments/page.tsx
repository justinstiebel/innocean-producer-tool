import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Clapperboard, Columns3, Plus } from "lucide-react";
import { Section } from "@/components/Section";
import { AddTreatmentForm } from "@/components/TreatmentForms";
import { requireUser } from "@/lib/session";
import { canEditJob, canSeeCosts, seesAllJobs } from "@/lib/domain";
import { readSummary } from "@/lib/treatments";
import type { BidRow, JobFileRow, JobRow, TreatmentRow } from "@/lib/database.types";

export const instant = false;

// Just the treatments: who sent what, in one line each. The breakdown
// opens on a click, so this page stays a clean list.
export default async function TreatmentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: me }, { data: tData }, { data: fData }, { data: bData }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
    supabase.from("treatments").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_files").select("*").eq("job_id", id).eq("kind", "treatment").order("created_at", { ascending: false }),
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };
  const editable = canEditJob(viewer);
  const treatments = (tData ?? []) as TreatmentRow[];
  const files = (fData ?? []) as JobFileRow[];
  const bids = canSeeCosts(viewer) ? ((bData ?? []) as BidRow[]) : [];
  const bidById = new Map(bids.map((b) => [b.id, b]));
  const used = new Set(treatments.map((t) => t.file_id));
  const freeFiles = files.filter((f) => !used.has(f.id)).map((f) => ({ id: f.id, name: f.name }));
  const rows = treatments.map((t) => ({ t, s: readSummary(t.summary) }));
  const summarised = rows.filter((r) => r.s).length;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="spread">
          <h1>Treatments</h1>
          {summarised > 1 && (
            <Link className="button" href={`/jobs/${job.id}/treatments/compare`}>
              <Columns3 size={16} strokeWidth={1.75} aria-hidden="true" />
              Side by side
            </Link>
          )}
        </div>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">{treatments.length} {treatments.length === 1 ? "treatment" : "treatments"}</span>
          {treatments.length > 0 && <span className="dot-sep">{summarised} summarised</span>}
        </div>
      </div>

      {treatments.length === 0 ? (
        <p className="muted">{editable ? "No treatments yet. Add the first one below." : "No treatments yet."}</p>
      ) : (
        <ul className="treatment-list">
          {rows.map(({ t, s }) => {
            const bid = t.bid_id ? bidById.get(t.bid_id) : undefined;
            return (
              <li key={t.id}>
                <Link href={`/jobs/${job.id}/treatments/${t.id}`} className="treatment-row">
                  <Clapperboard size={18} strokeWidth={1.5} aria-hidden="true" className="faint" />
                  <span className="treatment-text">
                    <strong>{t.vendor}{bid?.director ? <span className="muted"> · {bid.director}</span> : null}</strong>
                    <span className="muted small clamp-1">{s ? s.logline : "No summary yet"}</span>
                  </span>
                  <span className={`tag${s ? "" : " faint"}`}>{s ? (t.summary_source === "ai" ? "AI summary" : "Summary") : "To summarise"}</span>
                  <ChevronRight size={16} className="chev" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {editable && (
        <Section id="add" icon={Plus} title="Add a treatment" description="Upload the treatment and say which production company sent it.">
          <div className="section-body padded">
            <AddTreatmentForm jobId={job.id} files={freeFiles} bids={bids.map((b) => ({ id: b.id, vendor: b.vendor }))} />
          </div>
        </Section>
      )}
    </div>
  );
}
