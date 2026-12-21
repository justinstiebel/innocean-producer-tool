"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { uploadJobFile } from "@/lib/upload-client";
import { MAX_FILE_BYTES, formatBytes } from "@/lib/domain";
import { useFormStatus } from "react-dom";
import { Plus, Sparkles } from "lucide-react";
import { addTreatment, saveSummaryText, summarizeTreatment } from "@/app/jobs/treatment-actions";
import type { FormState } from "@/lib/action-helpers";
import { PrimaryButton } from "./PrimaryButton";

function Messages({ state }: { state: FormState }) {
  return (
    <>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </>
  );
}

function Submit({ label, pendingLabel, icon }: { label: string; pendingLabel: string; icon: "plus" | "spark" }) {
  const { pending } = useFormStatus();
  const Icon = icon === "plus" ? Plus : Sparkles;
  return (
    <button type="submit" disabled={pending} aria-busy={pending}>
      <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
      {pending ? pendingLabel : label}
    </button>
  );
}

// Upload the treatment and say who sent it, in one go. A file already
// uploaded under Files can be picked instead.
export function AddTreatmentForm({
  jobId,
  files,
  bids,
}: {
  jobId: string;
  files: { id: string; name: string }[];
  bids: { id: string; vendor: string }[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(addTreatment, {});
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setUploadError(null);
    const fd = new FormData(e.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (file) {
      if (file.size > MAX_FILE_BYTES) return setUploadError(`${file.name} is over ${formatBytes(MAX_FILE_BYTES)}.`);
      setUploading(true);
      const result = await uploadJobFile(jobId, "treatment", file);
      setUploading(false);
      if ("error" in result) return setUploadError(result.error);
      fd.set("file_id", result.id);
      if (fileInput.current) fileInput.current.value = "";
    } else if (!fd.get("file_id")) {
      return setUploadError("Choose the treatment file.");
    }
    startTransition(() => action(fd));
  }

  return (
    <form onSubmit={submit} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 220px" }}>
          Production company
          <input name="vendor" required maxLength={120} list="treatment-vendors" defaultValue={v("vendor")} />
          <datalist id="treatment-vendors">
            {[...new Set(bids.map((b) => b.vendor))].map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
        {bids.length > 0 && (
          <label style={{ flex: "1 1 160px" }}>
            Goes with bid
            <select name="bid_id" defaultValue={v("bid_id")}>
              <option value="">None</option>
              {bids.map((b) => <option key={b.id} value={b.id}>{b.vendor}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 240px" }}>
          Treatment file (PDF)
          <input ref={fileInput} type="file" accept=".pdf,.ppt,.pptx,.key,.doc,.docx" />
        </label>
        {files.length > 0 && (
          <label style={{ flex: "2 1 200px" }}>
            Or one already uploaded
            <select name="file_id" defaultValue={v("file_id")}>
              <option value="">Choose…</option>
              {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        )}
        <PrimaryButton label="Add treatment" win="Rolling" pendingLabel={uploading ? "Uploading…" : "Adding…"} pending={uploading || pending} />
      </div>
      {uploadError && <p className="notice error" role="alert">{uploadError}</p>}
      <Messages state={state} />
    </form>
  );
}

export function SummarizeForm({ id, again }: { id: string; again: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(summarizeTreatment, {});
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="id" value={id} />
      <div className="row" style={{ alignItems: "center" }}>
        <Submit label={again ? "Summarise again" : "Summarise with AI"} pendingLabel="Reading the treatment…" icon="spark" />
        <span className="faint small">Takes up to a minute. It describes, it doesn’t judge.</span>
      </div>
      <Messages state={state} />
    </form>
  );
}

export function SummaryTextForm({
  id,
  jobId,
  logline,
  approach,
}: {
  id: string;
  jobId: string;
  logline: string;
  approach: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveSummaryText, {});
  const v = (k: string, d: string) => state.values?.[k] ?? d;
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="job_id" value={jobId} />
      <label>
        In one line, what the film is
        <input name="logline" required maxLength={400} defaultValue={v("logline", logline)} />
      </label>
      <label>
        The director’s approach
        <textarea name="approach" rows={5} maxLength={1500} defaultValue={v("approach", approach)} />
      </label>
      <div className="row">
        <PrimaryButton label="Save summary" win="Clear as day" pendingLabel="Saving…" />
      </div>
      <Messages state={state} />
    </form>
  );
}
