"use client";

import { useActionState } from "react";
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

type Props = {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  job?: JobRow;
  submitLabel: string;
  readOnly?: boolean;
};

export function JobForm({ action, job, submitLabel, readOnly }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});

  return (
    <form action={formAction} className="stack">
      {job && <input type="hidden" name="id" value={job.id} />}
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <label>
          Title
          <input name="title" required defaultValue={job?.title} placeholder="e.g. TUCSON launch film" />
        </label>
        <div className="grid-3">
          <label>
            Job number
            <input name="job_number" defaultValue={job?.job_number ?? ""} placeholder="e.g. HMEAVA27-0001" />
          </label>
          <label>
            Client
            <input name="client" defaultValue={job?.client ?? ""} placeholder="e.g. Hyundai Motor Europe" />
          </label>
          <label>
            Brand
            <input name="brand" defaultValue={job?.brand ?? ""} placeholder="e.g. Hyundai" />
          </label>
        </div>
        <div className="grid-3">
          <label>
            Campaign
            <input name="campaign" defaultValue={job?.campaign ?? ""} placeholder="e.g. TUCSON" />
          </label>
          <label>
            Status
            <select name="status" defaultValue={job?.status ?? "briefing"}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label>
            Bidding
            <select name="bidding_mode" defaultValue={job?.bidding_mode ?? "triple"}>
              {BIDDING_MODES.map((m) => (
                <option key={m} value={m}>{BIDDING_LABELS[m]}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid-3">
          <label>
            Budget target (net)
            <input
              name="budget_target_net"
              inputMode="decimal"
              defaultValue={job?.budget_target_net ?? ""}
              placeholder="e.g. 250000"
            />
          </label>
          <label>
            Currency
            <input name="currency" defaultValue={job?.currency ?? "EUR"} maxLength={3} />
          </label>
          <label>
            Cost approval
            <select name="cost_approval" defaultValue={job?.cost_approval ?? "not_requested"}>
              {COST_APPROVALS.map((c) => (
                <option key={c} value={c}>{COST_APPROVAL_LABELS[c]}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Notes
          <textarea name="notes" defaultValue={job?.notes ?? ""} placeholder="Approver chain, deadlines, anything the team should know" />
        </label>
      </fieldset>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
      {!readOnly && (
        <div>
          <button type="submit" disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
        </div>
      )}
    </form>
  );
}
