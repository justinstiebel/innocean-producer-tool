"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronRight } from "lucide-react";
import type { JobRow } from "@/lib/database.types";
import {
  BIDDING_LABELS,
  BIDDING_MODES,
  COST_APPROVALS,
  COST_APPROVAL_LABELS,
  STATUSES,
  STATUS_LABELS,
} from "@/lib/domain";
import type { FormState } from "@/app/jobs/actions";
import { PrimaryButton } from "./PrimaryButton";

type Props = {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  job?: JobRow;
  submitLabel: string;
  winLabel: string;
  mode: "create" | "edit";
  readOnly?: boolean;
};

// Fields grouped by what they're about; rarely-used ones folded away
// when creating a job.
export function JobForm({ action, job, submitLabel, winLabel, mode, readOnly }: Props) {
  const [state, formAction] = useActionState<FormState, FormData>(action, {});
  // After an error, show what was typed rather than the saved values.
  const v = state.values;
  const val = (k: string, saved: string | number | null | undefined) => v?.[k] ?? (saved == null ? "" : String(saved));

  const status = (
    <label>
      Status
      <select name="status" defaultValue={val("status", job?.status ?? "briefing")}>
        {STATUSES.map((s) => (
          <option key={s} value={s}>{STATUS_LABELS[s]}</option>
        ))}
      </select>
    </label>
  );
  const costApproval = (
    <label>
      Cost approval
      <select name="cost_approval" defaultValue={val("cost_approval", job?.cost_approval ?? "not_requested")}>
        {COST_APPROVALS.map((c) => (
          <option key={c} value={c}>{COST_APPROVAL_LABELS[c]}</option>
        ))}
      </select>
    </label>
  );
  const notes = (
    <label>
      Notes
      <textarea name="notes" defaultValue={val("notes", job?.notes)} placeholder="Approver chain, hard deadlines, anything the team should know" />
    </label>
  );

  return (
    <form action={formAction} className="stack">
      {job && <input type="hidden" name="id" value={job.id} />}
      <fieldset disabled={readOnly} className="stack" style={{ gap: 20 }}>
        <div className="form-group">
          <div className="form-group-title">The job</div>
          <div className="grid-2">
            <label>
              Job number
              <input
                name="job_number"
                required
                defaultValue={val("job_number", job?.job_number)}
                placeholder="e.g. KSKBPE26-501"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                aria-describedby="job-number-hint"
                autoFocus={mode === "create"}
              />
              <span id="job-number-hint" className="faint" style={{ fontWeight: 400, fontSize: 12 }}>
                As issued by Account. It’s this job’s key everywhere.
              </span>
            </label>
            <label>
              Title
              <input name="title" required defaultValue={val("title", job?.title)} placeholder="e.g. TUCSON launch film" />
            </label>
          </div>
          <div className="grid-2">
            <label>
              Client
              <input name="client" defaultValue={val("client", job?.client)} placeholder="e.g. Hyundai Motor Europe" />
            </label>
            <label>
              Campaign
              <input name="campaign" defaultValue={val("campaign", job?.campaign)} placeholder="e.g. TUCSON" />
            </label>
          </div>
          <div className="grid-2">
            <label>
              Brand
              <input name="brand" defaultValue={val("brand", job?.brand)} placeholder="e.g. Hyundai" />
            </label>
          </div>
        </div>

        <div className="form-group">
          <div className="form-group-title">Budget and bidding</div>
          <div className="grid-3">
            <label>
              Budget target (net)
              <input name="budget_target_net" inputMode="decimal" defaultValue={val("budget_target_net", job?.budget_target_net)} placeholder="e.g. 250000" />
            </label>
            <label>
              Client price (net)
              <input name="client_price_net" inputMode="decimal" defaultValue={val("client_price_net", job?.client_price_net)} placeholder="What the client pays" />
            </label>
            <label>
              Currency
              <input name="currency" defaultValue={val("currency", job?.currency ?? "EUR")} maxLength={3} />
            </label>
            <label>
              Bidding
              <select name="bidding_mode" defaultValue={val("bidding_mode", job?.bidding_mode ?? "triple")}>
                {BIDDING_MODES.map((m) => (
                  <option key={m} value={m}>{BIDDING_LABELS[m]}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {mode === "edit" ? (
          <div className="form-group">
            <div className="form-group-title">Progress</div>
            <div className="grid-2">
              {status}
              {costApproval}
            </div>
            {notes}
          </div>
        ) : (
          <details className="accordion">
            <summary>
              <span />
              <span style={{ display: "flex", gap: 12, alignItems: "baseline", minWidth: 0 }}>
                <span className="title" style={{ fontWeight: 500 }}>More details</span>
                <span className="summary-text">Status, cost approval, notes</span>
              </span>
              <ChevronRight size={16} className="chev" aria-hidden="true" />
            </summary>
            <div className="accordion-body stack">
              <div className="grid-2">
                {status}
                {costApproval}
              </div>
              {notes}
            </div>
          </details>
        )}
      </fieldset>

      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
      {!readOnly && (
        <div className="form-actions">
          {mode === "create" ? (
            <PrimaryButton label={submitLabel} win={winLabel} pendingLabel="Saving…" />
          ) : (
            <SaveButton label={submitLabel} />
          )}
        </div>
      )}
    </form>
  );
}

// Secondary save, so the page keeps one primary action.
function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}
