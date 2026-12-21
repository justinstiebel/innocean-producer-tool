import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PrintButton } from "@/components/PrintButton";
import { requireUser } from "@/lib/session";
import { canSeeCosts, formatMoney } from "@/lib/domain";
import { COST_CATEGORIES, COST_CATEGORY_LABELS, sumLines } from "@/lib/costs";
import { readSummary } from "@/lib/treatments";
import type { AgencyCostRow, BidLineRow, BidRow, CostCategory, JobRow, TreatmentRow } from "@/lib/database.types";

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
  const viewer = { role: me?.role ?? null, isAdmin: profile.is_admin };
  const crumbs = [{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Client view" }];

  if (!canSeeCosts(viewer)) {
    return (
      <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
        <p className="notice"><Lock size={14} aria-hidden="true" /> The client view is for producers, account and the Head of Production.</p>
      </AppShell>
    );
  }

  const [{ data: bidData }, { data: lineData }, { data: costData }, { data: tData }] = await Promise.all([
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", id),
    supabase.from("agency_costs").select("*").eq("job_id", id),
    supabase.from("treatments").select("*").eq("job_id", id),
  ]);
  const lines = (lineData ?? []) as BidLineRow[];
  const treatments = (tData ?? []) as TreatmentRow[];
  const agency = Math.round(((costData ?? []) as AgencyCostRow[]).reduce((a, c) => a + Number(c.amount_net), 0) * 100) / 100;
  const money = (n: number | null) => formatMoney(n, job.currency);

  // Options: bids with figures that are still in play; the awarded one first.
  const options = ((bidData ?? []) as BidRow[])
    .filter((b) => b.status !== "declined" && b.status !== "invited")
    .map((b) => {
      const amounts = Object.fromEntries(
        lines.filter((l) => l.bid_id === b.id).map((l) => [l.category, Number(l.amount_net)]),
      ) as Partial<Record<CostCategory, number>>;
      const treatment =
        treatments.find((t) => t.bid_id === b.id) ??
        treatments.find((t) => t.vendor.trim().toLowerCase() === b.vendor.trim().toLowerCase());
      return { bid: b, amounts, production: sumLines(amounts), summary: treatment ? readSummary(treatment.summary) : null };
    })
    .filter((o) => o.production > 0)
    .sort((a, b) => Number(b.bid.status === "awarded") - Number(a.bid.status === "awarded"));
  const rows = COST_CATEGORIES.filter((c) => options.some((o) => o.amounts[c] != null));

  return (
    <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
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

            <section className="stack-sm">
              <h2 style={{ fontSize: 16, margin: 0 }}>Cost breakdown, net in {job.currency}</h2>
              <div className="table-wrap section-body">
                <table className="compare">
                  <thead>
                    <tr>
                      <th scope="col"> </th>
                      {options.map((o, i) => <th key={o.bid.id} scope="col">Option {String.fromCharCode(65 + i)} · {o.bid.vendor}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c}>
                        <th scope="row" style={{ fontWeight: 400 }}>{COST_CATEGORY_LABELS[c]}</th>
                        {options.map((o) => <td key={o.bid.id}>{o.amounts[c] != null ? money(o.amounts[c]!) : "–"}</td>)}
                      </tr>
                    ))}
                    {agency > 0 && (
                      <tr>
                        <th scope="row" style={{ fontWeight: 400 }}>Agency costs</th>
                        {options.map((o) => <td key={o.bid.id}>{money(agency)}</td>)}
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      {options.map((o) => <td key={o.bid.id}>{money(o.production + agency)}</td>)}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
