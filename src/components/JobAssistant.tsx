import Link from "next/link";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { dismissCheck, setAiLevel } from "@/app/jobs/assistant-actions";
import { AREA_PATHS, HEALTH_LABELS, ROLE_LABELS, SEVERITY_LABELS, fingerprint, type CheckItem, type Severity } from "@/lib/job-checks";
import { formatDateTime } from "@/lib/domain";
import { RefreshCheckButton } from "./RefreshCheckButton";

const LEVELS = [
  ["quiet", "Urgent only"],
  ["important", "Next two weeks"],
  ["all", "Everything"],
] as const;

// The producer's read of the job, on the job page: health, a two-line
// summary, and only what needs a decision, grouped by how soon it bites.
export function JobAssistant({
  jobId,
  health,
  summary,
  items,
  hiddenCount,
  generatedAt,
  editable,
  aiOn,
  level,
}: {
  jobId: string;
  health: "on_track" | "attention" | "stuck";
  summary: string | null;
  items: CheckItem[];
  hiddenCount: number;
  generatedAt: string | null;
  editable: boolean;
  aiOn: boolean;
  level: "all" | "important" | "quiet";
}) {
  const groups = (["now", "soon", "later"] as Severity[]).map((s) => ({ s, list: items.filter((i) => i.severity === s) })).filter((g) => g.list.length);
  return (
    <section className={`assistant health-${health}`} aria-labelledby="assistant-h">
      <div className="assistant-head">
        <div className="assistant-title">
          <span className="assistant-mark" aria-hidden="true"><Sparkles size={14} strokeWidth={2} /></span>
          <h2 id="assistant-h">Producer’s read</h2>
          <span className={`health-pill ${health}`}>{HEALTH_LABELS[health]}</span>
        </div>
        {editable && aiOn && <RefreshCheckButton jobId={jobId} />}
      </div>
      {summary && <p className="assistant-summary">{summary}</p>}
      {groups.length === 0 ? (
        <p className="assistant-empty">Nothing needs you on this job right now.{hiddenCount ? ` ${hiddenCount} smaller ${hiddenCount === 1 ? "point is" : "points are"} hidden by your notification level.` : ""}</p>
      ) : (
        <div className="assistant-groups">
          {groups.map((g) => (
            <div key={g.s} className={`assistant-group sev-${g.s}`}>
              <h3>{SEVERITY_LABELS[g.s]}</h3>
              <ul>
                {g.list.map((i) => (
                  <li key={i.key} className="check-item">
                    <div className="check-main">
                      <span className={`role-chip role-${i.role}`}>{ROLE_LABELS[i.role]}</span>
                      <strong>{i.title}</strong>
                      <span className="check-detail">{i.detail}</span>
                      <Link href={`/jobs/${jobId}/${AREA_PATHS[i.area]}`} className="check-action">
                        {i.action} <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    </div>
                    <form action={dismissCheck}>
                      <input type="hidden" name="job_id" value={jobId} />
                      <input type="hidden" name="fingerprint" value={fingerprint(i)} />
                      <button type="submit" className="quiet icon-only" aria-label={`Not now: ${i.title}`} title="Not now. It comes back if it changes.">
                        <X size={14} aria-hidden="true" />
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <form action={setAiLevel} className="level-switch" aria-label="How much the assistant shows you">
        <span className="faint small">Show me</span>
        {LEVELS.map(([v, label]) => (
          <button key={v} type="submit" name="ai_level" value={v} aria-pressed={level === v} className={level === v ? "on" : undefined}>
            {label}
          </button>
        ))}
      </form>
      <p className="assistant-foot">
        {aiOn
          ? generatedAt
            ? `Read ${formatDateTime(generatedAt)}. Health comes from fixed checks; the assistant adds what it finds across the documents.`
            : "The assistant hasn't read this job yet."
          : "Fixed checks only. The assistant is switched off on this site."}
      </p>
    </section>
  );
}
