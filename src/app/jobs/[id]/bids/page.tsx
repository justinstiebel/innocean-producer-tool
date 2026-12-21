import Link from "next/link";
import { notFound } from "next/navigation";
import { Calculator, ChevronRight, Columns3, Lock, ReceiptText } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AgencyCostForm, NewBidForm } from "@/components/BidForms";
import { Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { canEditJob, canSeeCosts, formatMoney } from "@/lib/domain";
import { BID_STATUS_LABELS, COST_CATEGORY_LABELS, bottomLine, compareBids, type BidInput } from "@/lib/costs";
import type { AgencyCostRow, BidLineRow, BidRow, CostCategory, JobRow } from "@/lib/database.types";
import { deleteAgencyCost } from "../../work-actions";

export const instant = false;

export default async function BidsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const { data: me } = await supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle();
  const viewer = { role: me?.role ?? null, isAdmin: profile.is_admin };
  const crumbs = [{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Bids" }];

  if (!canSeeCosts(viewer)) {
    return (
      <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
        <div className="stack-lg">
          <div className="page-head"><h1>Bids</h1></div>
          <p className="notice">
            <Lock size={14} aria-hidden="true" /> Bids and costs are visible to producers, account and the Head of Production.
          </p>
        </div>
      </AppShell>
    );
  }

  const [{ data: bidData }, { data: lineData }, { data: costData }] = await Promise.all([
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", id),
    supabase.from("agency_costs").select("*").eq("job_id", id).order("created_at"),
  ]);
  const bids = (bidData ?? []) as BidRow[];
  const lines = (lineData ?? []) as BidLineRow[];
  const agencyCosts = (costData ?? []) as AgencyCostRow[];
  const editable = canEditJob(viewer);
  const money = (n: number | null) => formatMoney(n, job.currency);

  const inputs: BidInput[] = bids.map((b) => ({
    id: b.id,
    vendor: b.vendor,
    status: b.status,
    lines: Object.fromEntries(
      lines.filter((l) => l.bid_id === b.id).map((l) => [l.category, Number(l.amount_net)]),
    ) as Partial<Record<CostCategory, number>>,
  }));
  const comparison = compareBids(inputs, { budgetTarget: job.budget_target_net, formatMoney: (n) => money(n) });
  const summary = new Map(comparison.bids.map((s) => [s.id, s]));
  const withCosts = comparison.bids.filter((s) => s.total > 0);
  // Bids in another currency than the job can't be compared fairly; say so instead of mixing.
  const otherCurrency = bids.filter((b) => b.currency !== job.currency);
  const line = bottomLine(withCosts, agencyCosts.map((c) => Number(c.amount_net)), job.budget_target_net);

  return (
    <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
      <div className="stack-lg">
        <div className="page-head">
          <h1>Bids</h1>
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
          description="One entry per production company. Open a bid to enter its costs line by line."
          aside={<span className="faint small">{bids.length} {bids.length === 1 ? "bid" : "bids"}</span>}
        >
          <div className="section-body stack">
            {bids.length > 0 ? (
              <ul className="bid-list">
                {bids.map((b) => {
                  const s = summary.get(b.id)!;
                  return (
                    <li key={b.id} className="bid-row">
                      <span>
                        <Link href={`/jobs/${job.id}/bids/${b.id}`}>{b.vendor}</Link>
                        <span className="sub">
                          {[b.director, b.received_on && `received ${b.received_on}`].filter(Boolean).join(" · ") || "No details yet"}
                        </span>
                      </span>
                      <span className="tag">{BID_STATUS_LABELS[b.status]}</span>
                      <span className="money">
                        {s.total > 0 ? money(s.total) : <span className="faint">No costs yet</span>}
                        <ChevronRight size={14} aria-hidden="true" className="faint" style={{ marginLeft: 6, verticalAlign: "-2px" }} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">{editable ? "No bids yet. Add the first one below when it comes in." : "No bids yet."}</p>
            )}
            {editable && (
              <div className="inset">
                <NewBidForm jobId={job.id} currency={job.currency} />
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
          description="Production cost plus the agency's own costs, against the budget target."
        >
          <div className="section-body stack">
            {line ? (
              <div className="bottom-line">
                <div><span>Production · {line.productionLabel}</span><span className="money">{money(line.production)}</span></div>
                <div><span>Agency own costs</span><span className="money">{money(line.agency)}</span></div>
                <div className="grand"><span>Total</span><span className="money">{money(line.total)}</span></div>
                {line.difference != null && (
                  <div>
                    <span>Against budget target {money(line.budgetTarget)}</span>
                    <span className={`money ${line.difference >= 0 ? "under" : "over"}`}>
                      {line.difference >= 0 ? `${money(line.difference)} under` : `${money(-line.difference)} over`}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="muted">Shows up once there is a bid with costs or an agency cost.</p>
            )}

            <div className="stack-sm">
              <h3 className="small" style={{ margin: 0 }}>Agency own costs</h3>
              {agencyCosts.length ? (
                <ul className="bid-list">
                  {agencyCosts.map((c) => (
                    <li key={c.id} className="bid-row">
                      <span>{c.label}</span>
                      <span className="money">{money(Number(c.amount_net))}</span>
                      {editable ? (
                        <form action={deleteAgencyCost}>
                          <input type="hidden" name="job_id" value={job.id} />
                          <input type="hidden" name="id" value={c.id} />
                          <button type="submit" className="quiet danger" aria-label={`Remove ${c.label}`}>Remove</button>
                        </form>
                      ) : <span />}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="faint small">None yet. Add things like edit suite hours, travel or agency production staff.</p>
              )}
            </div>
            {editable && (
              <div className="inset">
                <AgencyCostForm jobId={job.id} />
              </div>
            )}
          </div>
        </Section>
      </div>
    </AppShell>
  );
}
