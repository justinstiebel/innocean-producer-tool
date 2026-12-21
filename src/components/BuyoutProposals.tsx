import Link from "next/link";
import { Check, CircleHelp, Sparkles, UserRound, X } from "lucide-react";
import { rejectProposal } from "@/app/jobs/buyout-actions";
import { BUYOUT_KIND_LABELS, mediaText } from "@/lib/buyouts";
import { formatMoney } from "@/lib/domain";
import type { BuyoutProposalRow, BuyoutRow } from "@/lib/database.types";
import { BuyoutForm } from "./BuyoutForm";
import { Accordion } from "./Section";

// Buyout lines read from bids, waiting for a producer. Each one is accepted
// (after filling what the bid didn't say), or rejected.
export function BuyoutProposals({
  jobId,
  currency,
  proposals,
  bidNames,
  replaced,
  editable,
  contracts = [],
}: {
  jobId: string;
  currency: string;
  proposals: BuyoutProposalRow[];
  bidNames: Map<string, string>;
  replaced: Map<string, Pick<BuyoutRow, "id" | "name">>;
  editable: boolean;
  contracts?: { id: string; name: string }[];
}) {
  return (
    <ul className="proposal-list">
      {proposals.map((p) => {
        const updates = p.replaces_buyout_id ? replaced.get(p.replaces_buyout_id) : null;
        const facts = [
          BUYOUT_KIND_LABELS[p.kind],
          p.media.length ? mediaText(p.media) : null,
          p.territories,
          p.term_months ? `${p.term_months} months` : null,
          p.fee != null ? formatMoney(p.fee, currency) : null,
        ].filter(Boolean);
        return (
          <li key={p.id} className={`proposal${p.verdict === "unsure" ? " unsure" : ""}`}>
            <div className="proposal-head">
              <span className={`proposal-badge ${p.verdict}`}>
                {p.verdict === "unsure" ? <CircleHelp size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {p.verdict === "unsure" ? "Unsure" : updates ? "Changes a buyout" : "Buyout"}
              </span>
              <div className="proposal-text">
                <strong>{p.name}</strong>
                <q className="proposal-line">{p.line}</q>
                {facts.length > 0 && <span className="small muted">{facts.join(" · ")}</span>}
                {updates && <span className="small">Updates <strong>{updates.name}</strong> in the tracker.</span>}
                {p.reason && <span className="small faint">{p.reason}</span>}
              </div>
              <span className="proposal-source small faint">
                {p.source === "ai" ? <Sparkles size={12} aria-hidden="true" /> : <UserRound size={12} aria-hidden="true" />}
                {p.source === "ai" ? "Read from" : "Flagged on"}{" "}
                <Link href={`/jobs/${jobId}/bids/${p.bid_id}#buyouts`}>{bidNames.get(p.bid_id) ?? "the bid"}</Link>
              </span>
            </div>
            {editable && (
              <div className="proposal-actions">
                <Accordion icon={Check} title="Check and accept" summary={p.starts_on ? "Dates from the bid" : "Add the start date"}>
                  <BuyoutForm
                    jobId={jobId}
                    currency={currency}
                    contracts={contracts}
                    proposalId={p.id}
                    defaults={{
                      kind: p.kind,
                      name: p.name,
                      holder: p.holder ?? "",
                      media: p.media,
                      territories: p.territories ?? "",
                      starts_on: p.starts_on ?? "",
                      ends_on: p.ends_on ?? "",
                      fee: p.fee == null ? "" : String(p.fee),
                      extension_terms: p.renewal_terms ?? "",
                      notes: `From the bid: ${p.line}`.slice(0, 2000),
                      months: p.term_months ? String(p.term_months) : undefined,
                    }}
                  />
                </Accordion>
                <form action={rejectProposal}>
                  <input type="hidden" name="job_id" value={jobId} />
                  <input type="hidden" name="id" value={p.id} />
                  <button type="submit" className="quiet danger" aria-label={`Not a buyout: ${p.name}`}>
                    <X size={14} aria-hidden="true" /> Not a buyout
                  </button>
                </form>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
