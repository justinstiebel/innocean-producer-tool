"use client";

import { useActionState } from "react";
import { Flag, Sparkles } from "lucide-react";
import { flagBuyoutLine, scanBidForBuyouts } from "@/app/jobs/buyout-actions";
import type { FormState } from "@/lib/action-helpers";
import { BUYOUT_KINDS, BUYOUT_KIND_LABELS } from "@/lib/buyouts";

function Messages({ state }: { state: FormState }) {
  return (
    <>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </>
  );
}

// Asks the assistant to read the bid again and propose its buyout lines.
export function ScanBidButton({ jobId, bidId, hasProposals }: { jobId: string; bidId: string; hasProposals: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(scanBidForBuyouts, {});
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="bid_id" value={bidId} />
      <div className="row">
        <button type="submit" disabled={pending}>
          <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
          {pending ? "Reading the bid…" : hasProposals ? "Read the bid again" : "Find buyouts in this bid"}
        </button>
        <span className="faint small">Takes up to a minute. Nothing goes into the tracker until you accept it.</span>
      </div>
      <Messages state={state} />
    </form>
  );
}

// For when the assistant is off or missed a line.
export function FlagLineForm({ jobId, bidId }: { jobId: string; bidId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(flagBuyoutLine, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  return (
    <form action={action} className="stack-sm" id="flag-line">
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="bid_id" value={bidId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "3 1 260px" }}>
          The line, as the bid has it
          <input name="line" required maxLength={500} placeholder="e.g. Talent usage, 12 months online, EU" defaultValue={v("line")} />
        </label>
        <label style={{ flex: "2 1 180px" }}>
          Who or what
          <input name="name" maxLength={160} placeholder="e.g. Lead actress" defaultValue={v("name")} />
        </label>
        <label style={{ flex: "1 1 140px" }}>
          Type
          <select name="kind" defaultValue={v("kind", "actor")}>
            {BUYOUT_KINDS.map((k) => <option key={k} value={k}>{BUYOUT_KIND_LABELS[k]}</option>)}
          </select>
        </label>
        <button type="submit" disabled={pending}>
          <Flag size={16} strokeWidth={1.75} aria-hidden="true" />
          {pending ? "Flagging…" : "Flag as buyout"}
        </button>
      </div>
      <Messages state={state} />
    </form>
  );
}
