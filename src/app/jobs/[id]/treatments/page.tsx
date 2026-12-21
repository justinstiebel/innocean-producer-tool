import Link from "next/link";
import { notFound } from "next/navigation";
import { Clapperboard, Columns3, FileText, PencilLine, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Accordion, Section } from "@/components/Section";
import { AddTreatmentForm, SummarizeForm, SummaryTextForm } from "@/components/TreatmentForms";
import { requireUser } from "@/lib/session";
import { aiEnabled } from "@/lib/ai";
import { canEditJob, canSeeCosts, formatDateTime } from "@/lib/domain";
import { BRIEF_KIND_LABELS } from "@/lib/costs";
import { BRIEF_FIT_LABELS, TOPICS, TOPIC_LABELS, readSummary, type TreatmentSummary } from "@/lib/treatments";
import type { BidRow, BriefRow, JobFileRow, JobRow, TreatmentRow } from "@/lib/database.types";
import { deleteTreatment } from "../../treatment-actions";

export const instant = false;

export default async function TreatmentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const { data: me } = await supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle();
  const viewer = { role: me?.role ?? null, isAdmin: profile.is_admin };
  const editable = canEditJob(viewer);

  const [{ data: tData }, { data: fData }, { data: briefData }, bidsResult] = await Promise.all([
    supabase.from("treatments").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_files").select("*").eq("job_id", id).eq("kind", "treatment").order("created_at", { ascending: false }),
    supabase.from("briefs").select("*").eq("job_id", id).in("kind", ["creative_brief", "production_brief"]).order("version", { ascending: false }),
    canSeeCosts(viewer) ? supabase.from("bids").select("*").eq("job_id", id).order("created_at") : Promise.resolve({ data: [] }),
  ]);
  const treatments = (tData ?? []) as TreatmentRow[];
  const files = (fData ?? []) as JobFileRow[];
  const briefs = (briefData ?? []) as BriefRow[];
  const bids = (bidsResult.data ?? []) as BidRow[];
  const fileName = new Map(files.map((f) => [f.id, f.name]));
  const used = new Set(treatments.map((t) => t.file_id));
  const freeFiles = files.filter((f) => !used.has(f.id)).map((f) => ({ id: f.id, name: f.name }));
  const latest = (kind: BriefRow["kind"]) => briefs.find((b) => b.kind === kind);
  const summaries = treatments.map((t) => ({ t, s: readSummary(t.summary) }));
  const summarised = summaries.filter((x): x is { t: TreatmentRow; s: TreatmentSummary } => x.s !== null);
  const ai = aiEnabled();

  return (
    <AppShell
      profile={profile}
      crumbs={[{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Treatments" }]}
      jobId={job.id}
    >
      <div className="stack-lg">
        <div className="page-head">
          <h1>Treatments</h1>
          <div className="meta">
            <span>{job.job_number}</span>
            <span className="dot-sep">What each director proposes, side by side with the briefs. Summaries describe, they don’t judge.</span>
          </div>
        </div>

        {/* The briefs they answer */}
        <div className="brief-pair">
          {(["creative_brief", "production_brief"] as const).map((kind) => {
            const b = latest(kind);
            return (
              <div key={kind} className="brief-card">
                <div className="spread">
                  <strong className="small">{BRIEF_KIND_LABELS[kind]}</strong>
                  {b ? <span className="tag">Version {b.version}</span> : <Link className="small" href={`/jobs/${job.id}/briefs#${kind}`}>Add it</Link>}
                </div>
                {b ? <p className="brief-body small clamp">{b.body}</p> : <p className="faint small">Not written yet.</p>}
                {b && <Link className="small" href={`/jobs/${job.id}/briefs#${kind}`}>Read the full brief</Link>}
              </div>
            );
          })}
        </div>

        {/* Side by side */}
        {summarised.length > 1 && (
          <Section id="side-by-side" icon={Columns3} title="Side by side" description="The treatments’ main points next to each other.">
            <div className="section-body stack">
              <div className="table-wrap">
                <table className="compare side">
                  <thead>
                    <tr>
                      <th scope="col"> </th>
                      {summarised.map(({ t }) => <th key={t.id} scope="col">{t.vendor}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">The film</th>
                      {summarised.map(({ t, s }) => <td key={t.id}>{s.logline}</td>)}
                    </tr>
                    {TOPICS.filter((topic) => summarised.some(({ s }) => s.sections.some((x) => x.topic === topic && x.points.length))).map((topic) => (
                      <tr key={topic}>
                        <th scope="row">{TOPIC_LABELS[topic]}</th>
                        {summarised.map(({ t, s }) => {
                          const points = s.sections.find((x) => x.topic === topic)?.points ?? [];
                          return (
                            <td key={t.id}>
                              {points.length ? <ul>{points.map((p, i) => <li key={i}>{p}</li>)}</ul> : <span className="faint">Not covered</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Section>
        )}

        {/* One section per treatment */}
        {summaries.map(({ t, s }) => (
          <Section
            key={t.id}
            id={`t-${t.id}`}
            icon={Clapperboard}
            title={t.vendor}
            description={fileName.get(t.file_id) ?? undefined}
            aside={
              s ? (
                <span className="tag">{t.summary_source === "ai" ? "AI summary, check before sharing" : "Written by the team"}</span>
              ) : (
                <span className="faint small">No summary yet</span>
              )
            }
          >
            <div className="section-body stack">
              <p className="small" style={{ margin: 0 }}>
                <Link href={`/jobs/${job.id}/files/${t.file_id}`}>
                  <FileText size={12} aria-hidden="true" /> Open the treatment
                </Link>
                {t.summarized_at && <span className="faint"> · summary from {formatDateTime(t.summarized_at)}</span>}
              </p>

              {s ? (
                <div className="stack">
                  <p className="logline">{s.logline}</p>
                  {s.approach && <p className="brief-body">{s.approach}</p>}
                  {s.sections.some((x) => x.points.length) && (
                    <div className="topic-grid">
                      {s.sections.filter((x) => x.points.length).map((x) => (
                        <div key={x.topic} className="topic">
                          <h3>{TOPIC_LABELS[x.topic]}</h3>
                          <ul>{x.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
                        </div>
                      ))}
                    </div>
                  )}
                  {s.against_brief.length > 0 && (
                    <div className="stack-sm">
                      <h3 className="small" style={{ margin: 0 }}>Against the brief</h3>
                      <div className="table-wrap">
                        <table className="compare brief-fit">
                          <thead>
                            <tr><th scope="col">The brief asks for</th><th scope="col">The treatment</th><th scope="col">Match</th></tr>
                          </thead>
                          <tbody>
                            {s.against_brief.map((row, i) => (
                              <tr key={i}>
                                <td>{row.brief_point}</td>
                                <td>{row.treatment}</td>
                                <td className={`fit ${row.fit}`}>{BRIEF_FIT_LABELS[row.fit]}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {s.questions.length > 0 && (
                    <div className="stack-sm">
                      <h3 className="small" style={{ margin: 0 }}>To ask the director</h3>
                      <ul className="flags">{s.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="muted">
                  {editable
                    ? ai
                      ? "Let AI write a neutral summary, or write one yourself below."
                      : "Write a short, neutral summary below. AI summaries can be switched on later."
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
          </Section>
        ))}

        {treatments.length === 0 && !editable && <p className="muted">No treatments yet.</p>}

        {editable && (
          <Section id="add" icon={Clapperboard} title="Add a treatment" description="Pick an uploaded treatment file and say who sent it.">
            <div className="section-body padded">
              <AddTreatmentForm jobId={job.id} files={freeFiles} bids={bids.map((b) => ({ id: b.id, vendor: b.vendor }))} />
            </div>
          </Section>
        )}
      </div>
    </AppShell>
  );
}
