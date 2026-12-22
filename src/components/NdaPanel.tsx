"use client";

import { useActionState, useState } from "react";
import { saveNda } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import type { BidRow } from "@/lib/database.types";

// INNOCEAN's NDA stays INNOCEAN's document. Per vendor only four things change,
// so the tool keeps those, lays them out ready to paste, and tracks sent and signed.
export function NdaPanel({ bid, project, readOnly }: { bid: BidRow; project: string; readOnly: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveNda, {});
  const v = (k: keyof BidRow) => state.values?.[k] ?? ((bid[k] as string | null) ?? "");
  const [copied, setCopied] = useState(false);
  const date = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, ".");
  const fields = (f: FormData | null) => {
    const g = (k: string) => (f ? String(f.get(k) ?? "") : String(v(k as keyof BidRow))).trim();
    return [
      `Recipient: ${bid.vendor}${g("nda_address") ? `, ${g("nda_address").replace(/\s*\n\s*/g, ", ")}` : ""}`,
      `Project: ${project}`,
      `Place and date: ${[g("nda_place"), date].filter(Boolean).join(", ")}`,
      `Signed by: ${[g("nda_signatory"), g("nda_signatory_title")].filter(Boolean).join(", ") || "…"}`,
    ].join("\n");
  };

  return (
    <form action={action} className="stack-sm" key={state.ok ?? "nda"}>
      <input type="hidden" name="job_id" value={bid.job_id} />
      <input type="hidden" name="bid_id" value={bid.id} />
      <p className="nda-status small">
        {bid.nda_signed_on ? `Signed ${bid.nda_signed_on}.` : bid.nda_sent_on ? `Sent ${bid.nda_sent_on}, waiting for the signature.` : "Not sent yet. Nothing about the job goes to this vendor before it is signed."}
      </p>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 260px" }}>
          Company address
          <textarea name="nda_address" rows={2} maxLength={500} readOnly={readOnly} placeholder="Street, postcode, city, country" defaultValue={v("nda_address")} />
        </label>
        <label style={{ flex: "1 1 160px" }}>
          Place of signing
          <input name="nda_place" maxLength={120} readOnly={readOnly} placeholder="e.g. Frankfurt" defaultValue={v("nda_place")} />
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 200px" }}>
          Who signs for them
          <input name="nda_signatory" maxLength={120} readOnly={readOnly} placeholder="Name" defaultValue={v("nda_signatory")} />
        </label>
        <label style={{ flex: "1 1 200px" }}>
          Their title
          <input name="nda_signatory_title" maxLength={120} readOnly={readOnly} placeholder="e.g. Managing Director" defaultValue={v("nda_signatory_title")} />
        </label>
      </div>
      {!readOnly && (
        <div className="row">
          <button type="submit" name="step" value="save" disabled={pending}>Save</button>
          <button
            type="button"
            className="quiet"
            onClick={async (e) => {
              const form = (e.currentTarget as HTMLButtonElement).form;
              await navigator.clipboard?.writeText(fields(form ? new FormData(form) : null)).catch(() => undefined);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy the four NDA fields"}
          </button>
          {!bid.nda_sent_on && !bid.nda_signed_on && <button type="submit" name="step" value="sent" className="quiet" disabled={pending}>Mark as sent</button>}
          {!bid.nda_signed_on && <button type="submit" name="step" value="signed" disabled={pending}>Mark as signed</button>}
        </div>
      )}
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
