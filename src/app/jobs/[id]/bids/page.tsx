import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, Calculator, ChevronRight, Columns3, CornerDownRight, FileText, Lock, Plus, Shuffle } from "lucide-react";
import { NewBidForm } from "@/components/BidForms";
import { setBidNda } from "@/app/jobs/work-actions";
import { BottomLine } from "@/components/BottomLine";
import { TableMoney } from "@/components/Money";
import { Accordion, Section } from "@/components/Section";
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
  const running = withCosts.filter((s) => s.status !== "declined");
  const several = running.length > 1;
  const lowest = several ? Math.min(...running.map((s) => s.total)) : null;
  const scale = Math.max(1, Number(job.budget_target_net ?? 0), ...withCosts.map((s) => s.total));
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
            <span className="dot-sep bid-target">{job.budget_target_net != null && <i aria-hidden="true" />}Budget {money(job.budget_target_net)}</span>
            <span className="dot-sep">Net, {job.currency}</span>
          </div>
        </div>

        {/* 1. The bids: one card each, all bars on one scale */}
        <section id="bids" className="stack" aria-label="The bids">
          {bids.length > 0 ? (
            <ul className="bid-list bid-board">
              {bids.map((b) => {
                const s = summary.get(b.id)!;
                const over = lowest != null && s.status !== "declined" ? s.total - lowest : null;
                return (
                  <li key={b.id} className={`bid-card${s.status === "awarded" ? " awarded" : ""}${s.status === "declined" ? " declined" : ""}`}>
                    <div className="bid-who">
                      <Link href={`/jobs/${job.id}/bids/${b.id}`}>{b.vendor}</Link>
                      <span className="sub">{[b.director, b.executive_producer && `EP ${b.executive_producer}`].filter(Boolean).join(" · ") || "No details yet"}</span>
                      {(b.shoot_city || b.shoot_country || b.shoot_days) && (
                        <span className="sub">{[b.shoot_city ?? b.shoot_country, b.shoot_days && `${Number(b.shoot_days)} ${Number(b.shoot_days) === 1 ? "day" : "days"}`].filter(Boolean).join(" · ")}</span>
                      )}
                    </div>
                    <div className="bid-figure">
                      <strong>{s.total > 0 ? money(s.total) : <span className="faint">No costs yet</span>}</strong>
                      {s.total > 0 && over != null && several && <span className={over === 0 ? "good-text" : "muted"}>{over === 0 ? "Lowest" : `+${money(over)}`}</span>}
                    </div>
                    {s.total > 0 && b.currency === job.currency && (
                      <div className="bid-bar" aria-hidden="true">
                        <span style={{ width: `${(100 * s.total) / scale}%` }} />
                        {job.budget_target_net != null && <i style={{ left: `${(100 * Number(job.budget_target_net)) / scale}%` }} />}
                      </div>
                    )}
                    <div className="bid-chips">
                      <span className="tag">{BID_STATUS_LABELS[b.status]}</span>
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
                      {(toCheck.get(b.id) ?? 0) > 0 && (
                        <Link href={`/jobs/${job.id}/bids/${b.id}#buyouts`} className="tag tone-warn">
                          <BadgeCheck size={12} aria-hidden="true" /> {toCheck.get(b.id)} {toCheck.get(b.id) === 1 ? "buyout" : "buyouts"}
                        </Link>
                      )}
                      {b.file_id && (
                        <Link href={`/jobs/${job.id}/files/${b.file_id}`} className="tag">
                          <FileText size={11} aria-hidden="true" /> Bid file
                        </Link>
                      )}
                    </div>
                    {s.total > 0 && s.flags.length > 0 && (
                      <details className="bid-check">
                        <summary><ChevronRight size={14} aria-hidden="true" /> {s.flags.length} to check</summary>
                        <ul className="flags">
                          {s.flags.map((f, i) => <li key={i}>{f.text}</li>)}
                        </ul>
                        {s.possibleSaving > 0 && <p className="small muted">Up to {money(s.possibleSaving)} less if each line matched the lowest bid.</p>}
                      </details>
                    )}
                    {followUpsOf(b.id).map((f) => (
                      <div key={f.id} className="bid-row follow-up">
                        <span>
                          <CornerDownRight size={14} aria-hidden="true" className="faint" style={{ marginRight: 6, verticalAlign: "-2px" }} />
                          <Link href={`/jobs/${job.id}/bids/${f.id}`}>Follow-up from {f.vendor}</Link>
                          {(toCheck.get(f.id) ?? 0) > 0 && (
                            <Link href={`/jobs/${job.id}/bids/${f.id}#buyouts`} className="tag tone-warn" style={{ marginLeft: 8 }}>
                              <BadgeCheck size={12} aria-hidden="true" /> {toCheck.get(f.id)} to check
                            </Link>
                          )}
                          <span className="sub">{[BID_STATUS_LABELS[f.status], f.notes?.slice(0, 60)].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className="money">+{money(bidTotal(f.id))}</span>
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">No bids yet.</p>
          )}
          {editable && (
            <Accordion id="add-bid" icon={Plus} title="Add a bid" defaultOpen={bids.length === 0}>
              <NewBidForm jobId={job.id} currency={job.currency} mainBids={bids.map((b) => ({ id: b.id, name: b.vendor }))} />
            </Accordion>
          )}
        </section>

        {/* 2. Side by side */}
        {withCosts.length > 0 && (
          <Section
            id="compare"
            icon={Columns3}
            title="Side by side"
            aside={withCosts.length > 1 ? <span className="heat-key small muted"><i className="low" /> lowest <i className="high" /> highest</span> : undefined}
          >
            <div className="section-body stack">
              {otherCurrency.length > 0 && (
                <p className="notice error" role="alert">
                  {otherCurrency.map((b) => b.vendor).join(", ")} {otherCurrency.length === 1 ? "is" : "are"} not in {job.currency}. Convert before comparing.
                </p>
              )}
              <div className="table-wrap">
                <table className="compare heat">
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
                              {v == null ? "–" : <TableMoney amount={v} currency={job.currency} />}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="sub-row">
                      <td>Direct costs</td>
                      {withCosts.map((s) => <td key={s.id}><TableMoney amount={s.direct} currency={job.currency} /></td>)}
                    </tr>
                    <tr>
                      <td>Total</td>
                      {withCosts.map((s) => (
                        <td key={s.id} className={s.lowestTotal && withCosts.length > 1 ? "low" : undefined}>
                          <TableMoney amount={s.total} currency={job.currency} />
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </Section>
        )}

        {/* 3. Bottom line */}
        <Section
          id="bottom-line"
          icon={Calculator}
          title="Bottom line"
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
