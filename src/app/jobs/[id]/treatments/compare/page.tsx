import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { TOPICS, TOPIC_LABELS, readSummary, type TreatmentSummary } from "@/lib/treatments";
import type { JobRow, TreatmentRow } from "@/lib/database.types";

export const instant = false;

// The summarised treatments' main points next to each other.
export default async function CompareTreatmentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireUser();

  const [{ data: jobData }, { data: tData }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("treatments").select("*").eq("job_id", id).order("created_at"),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const summarised = ((tData ?? []) as TreatmentRow[])
    .map((t) => ({ t, s: readSummary(t.summary) }))
    .filter((x): x is { t: TreatmentRow; s: TreatmentSummary } => x.s !== null);
  const topics = TOPICS.filter((topic) => summarised.some(({ s }) => s.sections.some((x) => x.topic === topic && x.points.length)));

  return (
    <div className="stack-lg">
      <div className="page-head">
        <Link className="small back-link" href={`/jobs/${job.id}/treatments`}>
          <ArrowLeft size={14} aria-hidden="true" /> All treatments
        </Link>
        <h1>Side by side</h1>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">Summaries describe, they don’t judge.</span>
        </div>
      </div>

      {summarised.length < 2 ? (
        <p className="muted">Summarise at least two treatments to see them side by side.</p>
      ) : (
        <div className="table-wrap">
          <table className="compare side">
            <thead>
              <tr>
                <th scope="col"> </th>
                {summarised.map(({ t }) => (
                  <th key={t.id} scope="col">
                    <Link href={`/jobs/${job.id}/treatments/${t.id}`}>{t.vendor}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">The film</th>
                {summarised.map(({ t, s }) => <td key={t.id}>{s.logline}</td>)}
              </tr>
              {topics.map((topic) => (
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
      )}
    </div>
  );
}
