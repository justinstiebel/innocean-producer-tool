import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { BidSheet } from "@/components/BidSheet";
import { PrintButton } from "@/components/PrintButton";
import { requireUser } from "@/lib/session";
import { canSeeCosts, formatMoney, seesAllJobs } from "@/lib/domain";
import { foldFollowUps } from "@/lib/costs";
import { additionalCosts, sheetColumn, sheetOrder } from "@/lib/sheet";
import { readSummary } from "@/lib/treatments";
import type { AgencyCostRow, BidLineRow, BidRow, JobRow, TreatmentRow } from "@/lib/database.types";

export const instant = false;

// What account shows the client: each option's idea and its cost, plainly.
// No internal flags, notes or vendor comparisons beyond the figures.
export default async function ClientViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const { data: me } = await supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle();
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };

  if (!canSeeCosts(viewer)) {
    return (
      <>
        <p className="notice"><Lock size={14} aria-hidden="true" /> The client view is for producers, account and the Head of Production.</p>
      </>
    );
  }

  const [{ data: bidData }, { data: lineData }, { data: costData }, { data: tData }, { data: producerData }] = await Promise.all([
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", id),
    supabase.from("agency_costs").select("*").eq("job_id", id),
    supabase.from("treatments").select("*").eq("job_id", id),
    supabase.from("job_members").select("user_id").eq("job_id", id).eq("role", "producer"),
  ]);
  const producerIds = (producerData ?? []).map((m) => m.user_id as string);
  const { data: peopleData } = producerIds.length
    ? await supabase.from("people").select("user_id, full_name").in("user_id", producerIds)
    : { data: [] as { user_id: string; full_name: string }[] };
  const producers = (peopleData ?? []).map((p) => p.full_name).filter(Boolean).join(", ");
  const folded = foldFollowUps((bidData ?? []) as BidRow[], (lineData ?? []) as BidLineRow[]);
  const lines = folded.lines;
  const treatments = (tData ?? []) as TreatmentRow[];
  const agencyRows = ((costData ?? []) as AgencyCostRow[]).sort((a, b) => a.position - b.position);
  const agency = Math.round(agencyRows.reduce((a, c) => a + Number(c.amount_net), 0) * 100) / 100;
  const money = (n: number | null) => formatMoney(n, job.currency);

  // Options: bids with figures that are still in play; the awarded one first.
  const options = sheetOrder(folded.bids)
    .filter((b) => b.status !== "declined" && b.status !== "invited")
    .map((b) => {
      const own = lines.filter((l) => l.bid_id === b.id);
      // Notes on a line are the producer's own; the client never sees them.
      const sheet = sheetColumn(b, own.map((l) => ({ ...l, note: null })), { comments: b.exclusions ? `Not included: ${b.exclusions}` : null });
      const treatment =
        treatments.find((t) => t.bid_id === b.id) ??
        treatments.find((t) => t.vendor.trim().toLowerCase() === b.vendor.trim().toLowerCase());
      return { bid: b, sheet, production: sheet.total, summary: treatment ? readSummary(treatment.summary) : null };
    })
    .filter((o) => o.sheet.costs > 0)
    .sort((a, b) => Number(b.bid.status === "awarded") - Number(a.bid.status === "awarded"));
  const letter = (i: number) => String.fromCharCode(65 + i);

  return (
    <>
      <div className="stack-lg client-view">
        <div className="page-head">
          <div className="spread">
            <h1>{job.title}</h1>
            <PrintButton />
          </div>
          <div className="meta">
            {[job.client, job.campaign, job.job_number].filter(Boolean).map((m, i) => (
              <span key={i} className={i ? "dot-sep" : undefined}>{m}</span>
            ))}
            <span className="dot-sep">{new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</span>
          </div>
          <p className="faint small no-print" style={{ margin: 0 }}>
            This page is written for the client: no internal notes or checks. Read it through before you share it.
          </p>
        </div>

        {options.length === 0 ? (
          <p className="muted">Nothing to show yet. It fills in once bids have figures.</p>
        ) : (
          <>
            <div className="option-grid">
              {options.map((o, i) => (
                <article key={o.bid.id} className="option">
                  <div className="spread">
                    <span className="faint small">Option {String.fromCharCode(65 + i)}</span>
                    {o.bid.status === "awarded" && <span className="tag">Recommended by production</span>}
                  </div>
                  <h2>{o.bid.vendor}</h2>
                  {o.bid.director && <p className="muted small" style={{ margin: 0 }}>Director: {o.bid.director}</p>}
                  {o.summary ? (
                    <>
                      <p className="logline small-logline">{o.summary.logline}</p>
                      {o.summary.approach && <p className="small">{o.summary.approach}</p>}
                    </>
                  ) : (
                    <p className="faint small">Treatment summary to follow.</p>
                  )}
                  <dl className="option-figures">
                    <div><dt>Production</dt><dd className="money">{money(o.production)}</dd></div>
                    {agency > 0 && <div><dt>Agency costs</dt><dd className="money">{money(agency)}</dd></div>}
                    <div className="grand"><dt>Total, net</dt><dd className="money">{money(o.production + agency)}</dd></div>
                    {job.budget_target_net != null && (
                      <div>
                        <dt>Against budget</dt>
                        <dd className={`money ${job.budget_target_net - (o.production + agency) >= 0 ? "under" : "over"}`}>
                          {job.budget_target_net - (o.production + agency) >= 0
                            ? `${money(job.budget_target_net - (o.production + agency))} under`
                            : `${money(o.production + agency - job.budget_target_net)} over`}
                        </dd>
                      </div>
                    )}
                  </dl>
                </article>
              ))}
            </div>

            <section className="stack-sm bid-sheet">
              <h2 style={{ fontSize: 16, margin: 0 }}>Triple bid, net in {job.currency}</h2>
              <dl className="sheet-head">
                <div><dt>Job</dt><dd>{job.job_number}</dd></div>
                {job.client && <div><dt>Client</dt><dd>{[job.client, job.brand].filter(Boolean).join(" · ")}</dd></div>}
                {job.campaign && <div><dt>Project</dt><dd>{job.campaign}</dd></div>}
                {producers && <div><dt>Producer</dt><dd>{producers}</dd></div>}
              </dl>
              <BidSheet
                cols={options.map((o, i) => ({ ...o.sheet, vendor: `Option ${letter(i)} · ${o.bid.vendor}` }))}
                currency={job.currency}
                extras={additionalCosts(agencyRows, options.map((o) => o.bid.id), { foldFee: true })}
                budget={job.budget_target_net == null ? null : Number(job.budget_target_net)}
                details={false}
                approve
              />
            </section>
          </>
        )}
      </div>
    </>
  );
}
