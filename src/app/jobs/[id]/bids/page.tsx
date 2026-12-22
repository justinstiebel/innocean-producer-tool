import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, Calculator, ChevronRight, Columns3, CornerDownRight, FileText, Lock, ReceiptText, Shuffle } from "lucide-react";
import { NewBidForm } from "@/components/BidForms";
import { setBidNda } from "@/app/jobs/work-actions";
import { BottomLine } from "@/components/BottomLine";
import { Section } from "@/components/Section";
import { whatIfHref } from "@/lib/what-if/areas";
import { requireUser } from "@/lib/session";
import { canEditJob, canSeeCosts, formatMoney, seesAllJobs } from "@/lib/domain";
import { BID_STATUS_LABELS, COST_CATEGORY_LABELS, bidLinesOf, compareBids, type BidInput } from "@/lib/costs";
import type { AgencyCostRow, BidLineRow, BidRow, JobRow } from "@/lib/database.types";

export const instant = false;

export default async function BidsPage({ params }: { params: Promise<{ id: string }> }) {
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
        <div className="stack-lg">
          <div className="page-head"><h1>Bids</h1></div>
          <p className="notice">
            <Lock size={14} aria-hidden="true" /> Bids and costs are visible to producers, account and the Head of Production.
          </p>
        </div>
      </>
    );
  }

  const [{ data: bidData }, { data: lineData }, { data: costData }, { data: propData }] = await Promise.all([
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", id),
    supabase.from("agency_costs").select("*").eq("job_id", id).order("position").order("created_at"),
    supabase.from("buyout_proposals").select("bid_id").eq("job_id", id).eq("status", "proposed"),
  ]);
  const allBids = (bidData ?? []) as BidRow[];
  // Follow-up bids add to the main bid they follow; they don't compete with it.
  const bids = allBids.filter((b) => b.kind !== "follow_up");
  const followUps = allBids.filter((b) => b.kind === "follow_up");
  const toCheck = new Map<string, number>();
  for (const p of (propData ?? []) as { bid_id: string }[]) toCheck.set(p.bid_id, (toCheck.get(p.bid_id) ?? 0) + 1);
  const lines = (lineData ?? []) as BidLineRow[];
  const agencyCosts = (costData ?? []) as AgencyCostRow[];
  const editable = canEditJob(viewer);
  const money = (n: number | null) => formatMoney(n, job.currency);
  const bidTotal = (bidId: string) => lines.filter((l) => l.bid_id === bidId).reduce((a, l) => a + Number(l.amount_net), 0);
  const followUpsOf = (bidId: string) => followUps.filter((f) => f.follows_bid_id === bidId);
  const followUpTotal = (bidId: string) => followUpsOf(bidId).filter((f) => f.status !== "declined").reduce((a, f) => a + bidTotal(f.id), 0);

  const inputs: BidInput[] = bids.map((b) => ({
    id: b.id,
    vendor: b.vendor,
    status: b.status,
    ...bidLinesOf(lines.filter((l) => l.bid_id === b.id)),
    discount: b.discount_net == null ? null : Number(b.discount_net),
  }));
  const comparison = compareBids(inputs, { budgetTarget: job.budget_target_net, formatMoney: (n) => money(n) });
  const summary = new Map(comparison.bids.map((s) => [s.id, s]));
  const withCosts = comparison.bids.filter((s) => s.total > 0);
  // Bids in another currency than the job can't be compared fairly; say so instead of mixing.
  const otherCurrency = bids.filter((b) => b.currency !== job.currency);

  return (
    <>
      <div className="stack-lg">
        <div className="page-head">
          <div className="spread">
            <h1>Bids</h1>
            {withCosts.length > 0 && (
              <Link className="button" href={whatIfHref(job.id, "bids")}>
                <Shuffle size={16} strokeWidth={1.75} aria-hidden="true" />
                What if…
              </Link>
            )}
          </div>
          <div className="meta">
            <span>{job.job_number}</span>
            <span className="dot-sep">Budget target {money(job.budget_target_net)}</span>
            <span className="dot-sep">All figures net, in {job.currency}</span>
          </div>
        </div>

        {/* 1. The bids */}
        <Section
          id="bids"
          icon={ReceiptText}
          title="Bids"
          description="One entry per production company, with any follow-up bids under it. Open a bid to enter its costs and find its buyouts."
          aside={<span className="faint small">{bids.length} {bids.length === 1 ? "bid" : "bids"}</span>}
        >
          <div className="section-body stack">
            {bids.length > 0 ? (
              <ul className="bid-list">
                {bids.map((b) => {
                  const s = summary.get(b.id)!;
                  return (
                    <li key={b.id}>
                    <div className="bid-row">
                      <span>
                        <Link href={`/jobs/${job.id}/bids/${b.id}`}>{b.vendor}</Link>
                        <span className="sub">
                          {[b.director && `Director ${b.director}`, b.executive_producer && `EP ${b.executive_producer}`, b.received_on && `received ${b.received_on}`]
                            .filter(Boolean)
                            .join(" · ") || "No details yet"}
                          {b.file_id ? (
                            <>
                              {" · "}
                              <Link href={`/jobs/${job.id}/files/${b.file_id}`} className="faint">
                                <FileText size={11} aria-hidden="true" /> bid file
                              </Link>
                            </>
                          ) : (
                            <span className="faint"> · no file yet</span>
                          )}
                        </span>
                      </span>
                      <span className="row" style={{ gap: 6 }}>
                        {(toCheck.get(b.id) ?? 0) > 0 && (
                          <Link href={`/jobs/${job.id}/bids/${b.id}#buyouts`} className="tag tone-warn">
                            <BadgeCheck size={12} aria-hidden="true" /> {toCheck.get(b.id)} buyout {toCheck.get(b.id) === 1 ? "line" : "lines"} to check
                          </Link>
                        )}
                        {editable ? (
                          <form action={setBidNda}>
                            <input type="hidden" name="job_id" value={job.id} />
                            <input type="hidden" name="bid_id" value={b.id} />
                            <input type="hidden" name="signed" value={b.nda_signed_on ? "0" : "1"} />
                            <button
                              type="submit"
                              className={`nda-chip${b.nda_signed_on ? " on" : ""}`}
                              title={b.nda_signed_on ? `NDA signed ${b.nda_signed_on}. Tap to undo.` : "Tap once the NDA is signed"}
                            >
                              {b.nda_signed_on ? "NDA ✓" : "NDA needed"}
                            </button>
                          </form>
                        ) : (
                          <span className={`nda-chip${b.nda_signed_on ? " on" : ""}`}>{b.nda_signed_on ? "NDA ✓" : "No NDA"}</span>
                        )}
                        <span className="tag">{BID_STATUS_LABELS[b.status]}</span>
                      </span>
                      <span className="money">
                        {s.total > 0 ? money(s.total) : <span className="faint">No costs yet</span>}
                        <ChevronRight size={14} aria-hidden="true" className="faint" style={{ marginLeft: 6, verticalAlign: "-2px" }} />
                      </span>
                    </div>
                    {followUpsOf(b.id).map((f) => (
                      <div key={f.id} className="bid-row follow-up">
                        <span>
                          <CornerDownRight size={14} aria-hidden="true" className="faint" style={{ marginRight: 6, verticalAlign: "-2px" }} />
                          <Link href={`/jobs/${job.id}/bids/${f.id}`}>Follow-up from {f.vendor}</Link>
                          <span className="sub">{[f.received_on && `received ${f.received_on}`, f.notes?.slice(0, 80)].filter(Boolean).join(" · ") || "Adds to the bid above"}</span>
                        </span>
                        <span className="row" style={{ gap: 6 }}>
                          {(toCheck.get(f.id) ?? 0) > 0 && (
                            <Link href={`/jobs/${job.id}/bids/${f.id}#buyouts`} className="tag tone-warn">
                              <BadgeCheck size={12} aria-hidden="true" /> {toCheck.get(f.id)} to check
                            </Link>
                          )}
                          <span className="tag">{BID_STATUS_LABELS[f.status]}</span>
                        </span>
                        <span className="money">+{money(bidTotal(f.id))}</span>
                      </div>
                    ))}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">{editable ? "No bids yet. Add the first one below when it comes in." : "No bids yet."}</p>
            )}
            {editable && (
              <div className="inset">
                <NewBidForm jobId={job.id} currency={job.currency} mainBids={bids.map((b) => ({ id: b.id, name: b.vendor }))} />
              </div>
            )}
          </div>
        </Section>

        {/* 2. Side by side */}
        {withCosts.length > 0 && (
          <Section
            id="compare"
            icon={Columns3}
            title="Comparison"
            description="Each cost line side by side. Lowest live figure in green, highest in amber. Declined bids are shown but not used as benchmark."
          >
            <div className="section-body stack">
              {otherCurrency.length > 0 && (
                <p className="notice error" role="alert">
                  {otherCurrency.map((b) => b.vendor).join(", ")} {otherCurrency.length === 1 ? "is" : "are"} not in {job.currency}. Convert before comparing.
                </p>
              )}
              <div className="table-wrap">
                <table className="compare">
                  <thead>
                    <tr>
                      <th scope="col">Cost line</th>
                      {withCosts.map((s) => (
                        <th key={s.id} scope="col">
                          {s.vendor}
                          {s.status === "declined" && <span className="faint"> (declined)</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.matrix.map((row) => (
                      <tr key={row.category}>
                        <th scope="row" style={{ fontWeight: 400 }}>{COST_CATEGORY_LABELS[row.category]}</th>
                        {withCosts.map((s) => {
                          const v = row.amounts[s.id];
                          const several = row.low != null && row.high != null && row.low !== row.high && s.status !== "declined";
                          const cls = v == null ? "none" : several && v === row.low ? "low" : several && v === row.high ? "high" : undefined;
                          return (
                            <td key={s.id} className={cls}>
                              {v == null ? "–" : money(v)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="sub-row">
                      <td>Direct costs</td>
                      {withCosts.map((s) => <td key={s.id}>{money(s.direct)}</td>)}
                    </tr>
                    <tr>
                      <td>Total</td>
                      {withCosts.map((s) => (
                        <td key={s.id} className={s.lowestTotal && withCosts.length > 1 ? "low" : undefined}>
                          {money(s.total)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </Section>
        )}

        {/* 3. What to question */}
        {withCosts.length > 0 && (
          <Section
            id="flags"
            icon={Calculator}
            title="What to check"
            description="Calculated from the figures above. These are questions for the vendor, not verdicts."
          >
            <div className="section-body stack">
              {withCosts.length < 2 && (
                <p className="faint small">Line-by-line checks start once a second bid has costs.</p>
              )}
              {withCosts.map((s) => (
                <div key={s.id} className="stack-sm">
                  <div className="spread">
                    <strong>{s.vendor}</strong>
                    {s.possibleSaving > 0 && (
                      <span className="small muted">
                        Up to {money(s.possibleSaving)} if each line matched the lowest bid
                      </span>
                    )}
                  </div>
                  {s.flags.length ? (
                    <ul className="flags">
                      {s.flags.map((f, i) => <li key={i}>{f.text}</li>)}
                    </ul>
                  ) : (
                    <p className="faint small">Nothing stands out.</p>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* 4. Bottom line */}
        <Section
          id="bottom-line"
          icon={Calculator}
          title="Bottom line"
          description="Production cost plus the agency's own costs, against the budget target. Edit a cost and the total follows."
        >
          <div className="section-body padded">
            <BottomLine
              jobId={job.id}
              currency={job.currency}
              budget={job.budget_target_net}
              editable={editable}
              options={withCosts.filter((s) => s.status !== "declined").map((s) => ({ id: s.id, vendor: s.vendor, total: s.total + followUpTotal(s.id), followUps: followUpTotal(s.id), awarded: s.status === "awarded", lowest: s.lowestTotal }))}
              costs={agencyCosts.map((c) => ({ id: c.id, label: c.label, amount: Number(c.amount_net), kind: c.kind, quantity: Number(c.quantity), unit: c.unit, rate: c.rate == null ? null : Number(c.rate) }))}
            />
          </div>
        </Section>
      </div>
    </>
  );
}
