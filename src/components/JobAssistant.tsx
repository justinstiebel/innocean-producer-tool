import Link from "next/link";
import { X } from "lucide-react";
import { dismissCheck, setAiLevel } from "@/app/jobs/assistant-actions";
import { AREA_PATHS, fingerprint, type CheckItem, type Severity } from "@/lib/job-checks";
import { RefreshCheckButton } from "./RefreshCheckButton";

// Status as red / amber / green, readable at a glance.
export const RAG = {
  on_track: { tone: "green", label: "Green", hint: "On track" },
  attention: { tone: "amber", label: "Amber", hint: "Needs a look" },
  stuck: { tone: "red", label: "Red", hint: "Needs you" },
} as const;

// The producer's read of the job, on the job page: health, a two-line
// summary, and only what needs a decision, grouped by how soon it bites.
export function JobAssistant({
  jobId,
  health,
  summary,
  items,
  hiddenCount,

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
  // Quiet by design: no labels, no alarm colours, no grouping. A short
  // sentence and the few points worth a look, each one tap from its page.
  const list = groups.flatMap((g) => g.list);
  return (
    <section className={`assistant quiet health-${health}`} aria-labelledby="assistant-h">
      <div className="assistant-head">
        <span className={`rag rag-${RAG[health].tone}`} title={RAG[health].hint}>
          <i aria-hidden="true" />
          {RAG[health].label}
        </span>
        <h2 id="assistant-h" className="notation">{list.length ? `Worth a look · ${list.length}` : "Worth a look"}</h2>
        {editable && aiOn && <RefreshCheckButton jobId={jobId} />}
      </div>
      {summary && <p className="assistant-summary">{summary}</p>}
      {list.length === 0 ? (
        <p className="assistant-empty">Nothing needs you right now.</p>
      ) : (
        <ul className="quiet-list">
          {list.map((i) => (
            <li key={i.key} className={`check-item sev-${i.severity}`}>
              <Link href={`/jobs/${jobId}/${AREA_PATHS[i.area]}`} className="check-main" title={i.detail}>
                <strong>{i.title}</strong>
                <span className="check-action">{i.action}</span>
              </Link>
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
      )}
      {hiddenCount > 0 && level !== "all" && (
        <form action={setAiLevel} className="quiet-more">
          <button type="submit" name="ai_level" value="all" className="quiet small">Show {hiddenCount} smaller {hiddenCount === 1 ? "point" : "points"}</button>
        </form>
      )}
      {level === "all" && (
        <form action={setAiLevel} className="quiet-more">
          <button type="submit" name="ai_level" value="important" className="quiet small">Show fewer</button>
        </form>
      )}
    </section>
  );
}
