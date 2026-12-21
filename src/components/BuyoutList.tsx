import Link from "next/link";
import { FileText, Globe2, Repeat, Tv } from "lucide-react";
import {
  BUYOUT_KIND_LABELS,
  STATUS_LABELS,
  buyoutStatus,
  leftText,
  mediaText,
  periodText,
} from "@/lib/buyouts";
import { formatMoney } from "@/lib/domain";
import type { BuyoutRow } from "@/lib/database.types";

// One buyout: who, what it covers, until when, and how close the end is.
export function BuyoutSummary({
  b,
  today,
  job,
  contract,
}: {
  b: BuyoutRow;
  today: string;
  job?: { id: string; title: string; job_number: string | null };
  contract?: { id: string; name: string } | null;
}) {
  const status = buyoutStatus(b, today);
  return (
    <div className="buyout-main">
      <span className="tag">{BUYOUT_KIND_LABELS[b.kind]}</span>
      <div className="timing-text">
        <strong>{b.name}</strong>
        {(b.holder || job) && (
          <span className="muted small">
            {b.holder}
            {job && (
              <>
                {b.holder ? " · " : ""}
                <Link href={`/jobs/${job.id}/buyouts`}>{job.job_number ? `${job.job_number} ${job.title}` : job.title}</Link>
              </>
            )}
          </span>
        )}
        <span className="faint small row" style={{ gap: 12 }}>
          <span><Tv size={12} aria-hidden="true" /> {mediaText(b.media)}</span>
          <span><Globe2 size={12} aria-hidden="true" /> {b.territories || "Territories not set"}</span>
          {b.extension_terms && <span><Repeat size={12} aria-hidden="true" /> {b.extension_terms}</span>}
          {contract && <span><FileText size={12} aria-hidden="true" /> {contract.name}</span>}
        </span>
        {b.notes && <span className="small brief-body">{b.notes}</span>}
      </div>
      <div className="buyout-when">
        <span className={`buyout-status ${status}`}>{status === "active" || status === "perpetual" || status === "upcoming" ? STATUS_LABELS[status] : leftText(b.ends_on, today)}</span>
        <span className="muted small">{periodText(b.starts_on, b.ends_on)}</span>
        {b.fee !== null && <span className="faint small money">{formatMoney(b.fee, b.currency)}</span>}
      </div>
    </div>
  );
}
