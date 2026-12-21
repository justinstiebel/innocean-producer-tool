"use client";

import { useActionState } from "react";
import { saveBrief } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import type { BriefKind } from "@/lib/database.types";
import { PrimaryButton } from "./PrimaryButton";

type FileOption = { id: string; name: string };

export function BriefForm({
  jobId,
  kind,
  current,
  files,
  isFirst,
}: {
  jobId: string;
  kind: BriefKind;
  current: string;
  files: FileOption[];
  isFirst: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveBrief, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  return (
    <form action={action} className="stack-sm" key={state.ok ?? "form"}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="kind" value={kind} />
      <label>
        {isFirst ? "The brief" : "Updated brief"}
        <textarea name="body" rows={8} required maxLength={20000} defaultValue={v("body", current)} />
      </label>
      <div className="row" style={{ alignItems: "flex-end" }}>
        {!isFirst && (
          <label style={{ flex: "2 1 260px" }}>
            What changed
            <input name="change_note" maxLength={500} placeholder="e.g. Client added a 15s cut-down" defaultValue={v("change_note")} />
          </label>
        )}
        {files.length > 0 && (
          <label style={{ flex: "1 1 200px" }}>
            Source file
            <select name="file_id" defaultValue={v("file_id")}>
              <option value="">None</option>
              {files.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <PrimaryButton label={isFirst ? "Save brief" : "Save new version"} win="Locked in" pendingLabel="Saving…" />
        {!isFirst && <span className="faint small">Earlier versions stay as they were.</span>}
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
