"use client";

import { useActionState } from "react";
import { saveBrief } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import type { BriefKind } from "@/lib/database.types";
import { PrimaryButton } from "./PrimaryButton";

// Correct or type the brief's text. Saves as a new version, keeping the
// same source file, so nothing earlier is lost.
export function BriefForm({
  jobId,
  kind,
  current,
  fileId,
  isFirst,
}: {
  jobId: string;
  kind: BriefKind;
  current: string;
  fileId?: string | null;
  isFirst: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveBrief, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  return (
    <form action={action} className="stack-sm" key={state.ok ?? "form"}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="kind" value={kind} />
      {fileId && <input type="hidden" name="file_id" value={fileId} />}
      <label>
        {isFirst ? "Type or paste the brief" : "Text of the brief"}
        <textarea name="body" rows={10} required maxLength={60000} defaultValue={v("body", current)} />
      </label>
      {!isFirst && (
        <label>
          What changed
          <input name="change_note" maxLength={500} placeholder="e.g. Corrected the film lengths" defaultValue={v("change_note")} />
        </label>
      )}
      <div className="row">
        <PrimaryButton label={isFirst ? "Save brief" : "Save as new version"} win="Locked in" pendingLabel="Saving…" />
        <span className="faint small">Use # for a heading and - for a list item.</span>
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
