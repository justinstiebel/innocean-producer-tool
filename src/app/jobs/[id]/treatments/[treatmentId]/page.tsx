import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, PencilLine, Trash2 } from "lucide-react";
import { Accordion } from "@/components/Section";
import { SummarizeForm, SummaryTextForm } from "@/components/TreatmentForms";
import { TreatmentSummaryView } from "@/components/TreatmentSummaryView";
import { requireUser } from "@/lib/session";
import { aiEnabled } from "@/lib/ai";
import { canEditJob, canSeeCosts, formatDateTime, seesAllJobs } from "@/lib/domain";
import { BRIEF_KIND_LABELS } from "@/lib/costs";
import { readSummary } from "@/lib/treatments";
import type { BidRow, BriefRow, JobFileRow, JobRow, TreatmentRow } from "@/lib/database.types";
import { deleteTreatment } from "../../../treatment-actions";

export const instant = false;

const UUID = /^[0-9a-f-]{36}$/i;

// One treatment: the file, the neutral summary, and the briefs it answers.
export default async function TreatmentPage({ params }: { params: Promise<{ id: string; treatmentId: string }> }) {
  const { id, treatmentId } = await params;
  if (!UUID.test(id) || !UUID.test(treatmentId)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: me }, { data: tData }, { data: briefData }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
    supabase.from("treatments").select("*").eq("id", treatmentId).eq("job_id", id).maybeSingle(),
    supabase.from("briefs").select("id, kind, version").eq("job_id", id).in("kind", ["creative_brief", "production_brief"]).order("version", { ascending: false }),
  ]);
  if (!jobData || !tData) notFound();
  const job = jobData as JobRow;
  const t = tData as TreatmentRow;
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };
  const editable = canEditJob(viewer);

  const [{ data: fData }, bidResult] = await Promise.all([
    supabase.from("job_files").select("*").eq("id", t.file_id).maybeSingle(),
    t.bid_id && canSeeCosts(viewer) ? supabase.from("bids").select("*").eq("id", t.bid_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const file = fData as JobFileRow | null;
  const bid = bidResult.data as BidRow | null;
  const briefs = (briefData ?? []) as Pick<BriefRow, "id" | "kind" | "version">[];
  const latest = (kind: BriefRow["kind"]) => briefs.find((b) => b.kind === kind);
  const s = readSummary(t.summary);
  const ai = aiEnabled();

  return (
    <div className="stack-lg">
      <div className="page-head">
        <Link className="small back-link" href={`/jobs/${job.id}/treatments`}>
          <ArrowLeft size={14} aria-hidden="true" /> All treatments
        </Link>
        <div className="spread">
          <h1>{t.vendor}</h1>
          {s && <span className="tag">{t.summary_source === "ai" ? "AI summary, check before sharing" : "Written by the team"}</span>}
        </div>
        <div className="meta">
          <span>{job.job_number}</span>
          {bid?.director && <span className="dot-sep">Director {bid.director}</span>}
          {t.summarized_at && <span className="dot-sep">Summary from {formatDateTime(t.summarized_at)}</span>}
        </div>
      </div>

      <div className="row wrap small">
        {file && (
          <Link className="file-chip" href={`/jobs/${job.id}/files/${file.id}`}>
            <FileText size={14} aria-hidden="true" /> {file.name}
          </Link>
        )}
        {(["creative_brief", "production_brief"] as const).map((kind) => {
          const b = latest(kind);
          return b ? (
            <Link key={kind} className="faint" href={`/jobs/${job.id}/briefs#${kind}`}>
              {BRIEF_KIND_LABELS[kind]} v{b.version}
            </Link>
          ) : (
            <span key={kind} className="faint">No {BRIEF_KIND_LABELS[kind].toLowerCase()} yet</span>
          );
        })}
      </div>

      {s ? (
        <TreatmentSummaryView s={s} />
      ) : (
        <p className="muted">
          {editable
            ? ai
              ? "No summary yet. Let AI write a neutral one, or write it yourself."
              : "No summary yet. Write a short, neutral one below."
            : "The producer hasn’t summarised this treatment yet."}
        </p>
      )}

      {editable && ai && <SummarizeForm id={t.id} again={Boolean(s)} />}

      {editable && (
        <Accordion icon={PencilLine} title={s ? "Correct the summary" : "Write the summary"} summary="Your words replace the AI’s">
          <SummaryTextForm id={t.id} jobId={job.id} logline={s?.logline ?? ""} approach={s?.approach ?? ""} />
          <form action={deleteTreatment} className="row" style={{ marginTop: 16 }}>
            <input type="hidden" name="job_id" value={job.id} />
            <input type="hidden" name="id" value={t.id} />
            <button type="submit" className="quiet danger">
              <Trash2 size={14} aria-hidden="true" /> Remove this treatment
            </button>
          </form>
        </Accordion>
      )}
    </div>
  );
}
