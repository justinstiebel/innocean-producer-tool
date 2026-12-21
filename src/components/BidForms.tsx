"use client";

import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { Plus } from "lucide-react";
import { addAgencyCost, createBid, updateBid } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import { BID_STATUSES, BID_STATUS_LABELS, COST_CATEGORIES, COST_CATEGORY_LABELS, ON_TOP } from "@/lib/costs";
import { formatMoney, parseAmount } from "@/lib/domain";
import type { BidRow, CostCategory } from "@/lib/database.types";
import { PrimaryButton } from "./PrimaryButton";

type FileOption = { id: string; name: string };

function Messages({ state }: { state: FormState }) {
  return (
    <>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </>
  );
}

function SmallSubmit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
      {pending ? pendingLabel : label}
    </button>
  );
}

export function NewBidForm({ jobId, currency }: { jobId: string; currency: string }) {
  const [state, action] = useActionState<FormState, FormData>(createBid, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="currency" value={currency} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 200px" }}>
          Production company
          <input name="vendor" required maxLength={120} placeholder="e.g. North Films" defaultValue={v("vendor")} />
        </label>
        <label style={{ flex: "2 1 180px" }}>
          Director
          <input name="director" maxLength={120} defaultValue={v("director")} />
        </label>
        <label style={{ flex: "1 1 150px" }}>
          Received
          <input name="received_on" type="date" defaultValue={v("received_on")} />
        </label>
        <SmallSubmit label="Add bid" pendingLabel="Adding…" />
      </div>
      <Messages state={state} />
    </form>
  );
}

type Line = { amount: number; note: string | null };

export function BidEditForm({
  bid,
  lines,
  files,
  readOnly,
}: {
  bid: BidRow;
  lines: Partial<Record<CostCategory, Line>>;
  files: FileOption[];
  readOnly: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(updateBid, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  const initial = useMemo(() => {
    const out: Record<string, string> = {};
    for (const c of COST_CATEGORIES) out[c] = lines[c] != null ? String(lines[c]!.amount) : "";
    return out;
  }, [lines]);
  const [amounts, setAmounts] = useState<Record<string, string>>(initial);
  const value = (c: CostCategory) => {
    const n = parseAmount(amounts[c] ?? "");
    return n == null || Number.isNaN(n) ? 0 : n;
  };
  const direct = COST_CATEGORIES.filter((c) => !ON_TOP.includes(c)).reduce((a, c) => a + value(c), 0);
  const total = COST_CATEGORIES.reduce((a, c) => a + value(c), 0);

  return (
    <form action={action} className="stack">
      <input type="hidden" name="job_id" value={bid.job_id} />
      <input type="hidden" name="bid_id" value={bid.id} />
      <fieldset disabled={readOnly} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "2 1 200px" }}>
            Production company
            <input name="vendor" required maxLength={120} defaultValue={v("vendor", bid.vendor)} />
          </label>
          <label style={{ flex: "2 1 180px" }}>
            Director
            <input name="director" maxLength={120} defaultValue={v("director", bid.director ?? "")} />
          </label>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "1 1 150px" }}>
            Status
            <select name="status" defaultValue={v("status", bid.status)}>
              {BID_STATUSES.map((s) => (
                <option key={s} value={s}>{BID_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label style={{ flex: "1 1 150px" }}>
            Received
            <input name="received_on" type="date" defaultValue={v("received_on", bid.received_on ?? "")} />
          </label>
          <label style={{ flex: "0 1 110px" }}>
            Currency
            <input name="currency" maxLength={3} defaultValue={v("currency", bid.currency)} />
          </label>
          {files.length > 0 && (
            <label style={{ flex: "2 1 220px" }}>
              Bid file
              <select name="file_id" defaultValue={v("file_id", bid.file_id ?? "")}>
                <option value="">None</option>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="stack-sm">
          <h3 className="small" style={{ margin: 0 }}>Costs, net</h3>
          <p className="faint small" style={{ margin: 0 }}>
            One figure per line as the vendor quotes it. Leave a line empty if the bid doesn’t include it.
          </p>
          <div className="cost-grid">
            {COST_CATEGORIES.map((c) => (
              <div key={c} className="cost-line">
                <label htmlFor={`line_${c}`} style={{ fontWeight: ON_TOP.includes(c) ? 500 : 400 }}>
                  {COST_CATEGORY_LABELS[c]}
                </label>
                <input
                  id={`line_${c}`}
                  name={`line_${c}`}
                  inputMode="decimal"
                  placeholder="0"
                  value={amounts[c] ?? ""}
                  onChange={(e) => setAmounts((a) => ({ ...a, [c]: e.target.value }))}
                  aria-label={`${COST_CATEGORY_LABELS[c]} amount`}
                />
                <input
                  className="note"
                  name={`note_${c}`}
                  maxLength={300}
                  placeholder="Note"
                  defaultValue={v(`note_${c}`, lines[c]?.note ?? "")}
                  aria-label={`${COST_CATEGORY_LABELS[c]} note`}
                />
              </div>
            ))}
            <div className="cost-line total">
              <span>Direct costs</span>
              <span className="money">{formatMoney(Math.round(direct * 100) / 100, bid.currency)}</span>
              <span />
            </div>
            <div className="cost-line total" style={{ borderTop: 0, paddingTop: 0 }}>
              <span>Total with fee and contingency</span>
              <span className="money">{formatMoney(Math.round(total * 100) / 100, bid.currency)}</span>
              <span />
            </div>
          </div>
        </div>

        <label>
          Notes
          <textarea name="notes" rows={3} maxLength={4000} defaultValue={v("notes", bid.notes ?? "")} />
        </label>

        {!readOnly && (
          <div className="row">
            <PrimaryButton label="Save bid" win="Numbers in" pendingLabel="Saving…" />
          </div>
        )}
      </fieldset>
      <Messages state={state} />
    </form>
  );
}

export function AgencyCostForm({ jobId }: { jobId: string }) {
  const [state, action] = useActionState<FormState, FormData>(addAgencyCost, {});
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "3 1 240px" }}>
          Agency cost
          <input name="label" required maxLength={200} placeholder="e.g. Agency producer travel to the shoot" defaultValue={v("label")} />
        </label>
        <label style={{ flex: "1 1 130px" }}>
          Amount, net
          <input name="amount" required inputMode="decimal" placeholder="0" defaultValue={v("amount")} />
        </label>
        <SmallSubmit label="Add" pendingLabel="Adding…" />
      </div>
      <Messages state={state} />
    </form>
  );
}
