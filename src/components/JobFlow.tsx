import { Check } from "lucide-react";
import { setJobStatus } from "@/app/jobs/actions";
import { FLOW_HINTS, STATUSES, STATUS_LABELS } from "@/lib/domain";
import type { JobStatus } from "@/lib/database.types";

// The job's stage in the flow, with the way on. One tap moves it forward.
export function JobFlow({ jobId, status, editable }: { jobId: string; status: JobStatus; editable: boolean }) {
  const at = STATUSES.indexOf(status);
  const next = STATUSES[at + 1];
  return (
    <section className="flow" aria-label="Job stage">
      <ol className="flow-steps">
        {STATUSES.map((s, i) => (
          <li key={s} className={i < at ? "done" : i === at ? "current" : undefined} aria-current={i === at ? "step" : undefined}>
            <span className="flow-dot" aria-hidden="true">{i < at ? <Check size={12} strokeWidth={2.5} /> : i + 1}</span>
            <span className="flow-label">{STATUS_LABELS[s]}</span>
          </li>
        ))}
      </ol>
      <div className="flow-now">
        <p>
          <strong>{STATUS_LABELS[status]}.</strong> <span className="muted">{FLOW_HINTS[status].doing}</span>
        </p>
        {editable && next && (
          <form action={setJobStatus}>
            <input type="hidden" name="id" value={jobId} />
            <input type="hidden" name="status" value={next} />
            <button type="submit" className="small-button" aria-label={`Move to ${STATUS_LABELS[next]}`}>
              {FLOW_HINTS[status].done}? Move to {STATUS_LABELS[next]}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
