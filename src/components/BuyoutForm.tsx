"use client";

import { useActionState, useState } from "react";
import { saveBuyout } from "@/app/jobs/buyout-actions";
import type { FormState } from "@/lib/action-helpers";
import { BUYOUT_KINDS, BUYOUT_KIND_LABELS, MEDIA, MEDIA_LABELS } from "@/lib/buyouts";
import { PrimaryButton } from "./PrimaryButton";

export type BuyoutDefaults = {
  id?: string;
  kind?: string;
  name?: string;
  holder?: string;
  media?: string[];
  territories?: string;
  starts_on?: string;
  ends_on?: string;
  fee?: string;
  extension_terms?: string;
  notes?: string;
  file_id?: string;
  months?: string;
};

export function BuyoutForm({
  jobId,
  currency,
  contracts = [],
  defaults = {},
  proposalId,
}: {
  jobId: string;
  currency: string;
  contracts?: { id: string; name: string }[];
  defaults?: BuyoutDefaults;
  /** Accepting a suggestion from a bid. */
  proposalId?: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveBuyout, {});
  const v = (k: Exclude<keyof BuyoutDefaults, "media">, d = "") => state.values?.[k] ?? defaults[k] ?? d;
  const editing = Boolean(defaults.id) && !proposalId;
  const [period, setPeriod] = useState(
    state.values?.period ?? (defaults.ends_on ? "date" : editing ? "none" : "months"),
  );
  const prefix = proposalId ? `p-${proposalId.slice(0, 8)}-` : defaults.id ? `b-${defaults.id.slice(0, 8)}-` : "new-b-";
  const media = new Set(defaults.media ?? []);

  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      {defaults.id && !proposalId && <input type="hidden" name="id" value={defaults.id} />}
      {proposalId && <input type="hidden" name="proposal_id" value={proposalId} />}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "3 1 220px" }}>
          Who or what
          <input name="name" required maxLength={160} placeholder="e.g. Lead actress, or the track title" defaultValue={v("name")} />
        </label>
        <label style={{ flex: "1 1 140px" }}>
          Type
          <select name="kind" defaultValue={v("kind", "actor")}>
            {BUYOUT_KINDS.map((k) => <option key={k} value={k}>{BUYOUT_KIND_LABELS[k]}</option>)}
          </select>
        </label>
      </div>
      <label>
        Agency or rights holder
        <input name="holder" maxLength={160} placeholder="e.g. the talent agency, label or publisher" defaultValue={v("holder")} />
      </label>

      <fieldset className="checks">
        <legend>Media</legend>
        {MEDIA.map((m) => (
          <label key={m} className="check" htmlFor={`${prefix}m-${m}`}>
            <input id={`${prefix}m-${m}`} type="checkbox" name="media" value={m} defaultChecked={media.has(m)} />
            {MEDIA_LABELS[m]}
          </label>
        ))}
      </fieldset>

      <label>
        Territories
        <input name="territories" maxLength={2000} placeholder="e.g. Germany, Austria, Switzerland" defaultValue={v("territories")} />
      </label>

      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 150px" }}>
          Starts
          <input name="starts_on" type="date" required defaultValue={v("starts_on")} />
        </label>
        <label style={{ flex: "1 1 170px" }}>
          Period
          <select name="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="months">A number of months</option>
            <option value="date">Until a date</option>
            <option value="none">No end date</option>
          </select>
        </label>
        {period === "months" && (
          <label style={{ flex: "1 1 110px" }}>
            Months
            <input name="months" type="number" min={1} max={240} step={1} required defaultValue={state.values?.months ?? defaults.months ?? "12"} />
          </label>
        )}
        {period === "date" && (
          <label style={{ flex: "1 1 150px" }}>
            Ends
            <input name="ends_on" type="date" required defaultValue={v("ends_on")} />
          </label>
        )}
      </div>

      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 150px" }}>
          Fee ({currency}, net)
          <input name="fee" inputMode="decimal" placeholder="e.g. 12000" defaultValue={v("fee")} />
        </label>
        <label style={{ flex: "2 1 240px" }}>
          Option to extend
          <input name="extension_terms" maxLength={500} placeholder="e.g. +12 months for 80% of the fee" defaultValue={v("extension_terms")} />
        </label>
      </div>

      {contracts.length > 0 && (
        <label>
          Contract
          <select name="file_id" defaultValue={v("file_id")}>
            <option value="">None</option>
            {contracts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}

      <label>
        Notes
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={v("notes")} />
      </label>
      <div className="row">
        <PrimaryButton
          label={proposalId ? "Accept into the tracker" : editing ? "Save changes" : "Add buyout"}
          win={editing ? "Updated" : "Rights logged"}
          pendingLabel="Saving…"
        />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
