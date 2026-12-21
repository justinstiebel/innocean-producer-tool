"use client";

import { useActionState } from "react";
import { RefreshCw } from "lucide-react";
import { refreshJobCheck } from "@/app/jobs/assistant-actions";
import type { FormState } from "@/lib/action-helpers";

export function RefreshCheckButton({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(refreshJobCheck, {});
  return (
    <form action={action} className="row" style={{ gap: 8 }}>
      <input type="hidden" name="job_id" value={jobId} />
      {state.error && <span className="small bad-text" role="alert">{state.error}</span>}
      <button type="submit" className="quiet" disabled={pending} aria-label="Read the job again">
        <RefreshCw size={14} aria-hidden="true" className={pending ? "spin" : undefined} />
        {pending ? "Reading…" : "Read again"}
      </button>
    </form>
  );
}
