import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { PrintButton } from "@/components/PrintButton";
import { requireUser } from "@/lib/session";
import { canSeeCosts, formatMoney, seesAllJobs } from "@/lib/domain";
import { COST_CATEGORIES, COST_CATEGORY_LABELS, foldFollowUps, sumLines } from "@/lib/costs";
import { readSummary } from "@/lib/treatments";
import type { AgencyCostRow, BidLineRow, BidLineStatus, BidRow, CostCategory, JobRow, TreatmentRow } from "@/lib/database.types";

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
  const feeTotal = Math.round(agencyRows.filter((a) => a.kind !== "cost").reduce((t, c) => t + Number(c.amount_net), 0) * 100) / 100;
  const agency = Math.round(agencyRows.reduce((a, c) => a + Number(c.amount_net), 0) * 100) / 100;
  const money = (n: number | null) => formatMoney(n, job.currency);

  // Options: bids with figures that are still in play; the awarded one first.
  const options = folded.bids
    .filter((b) => b.status !== "declined" && b.status !== "invited")
    .map((b) => {
      const own = lines.filter((l) => l.bid_id === b.id);
      const amounts = Object.fromEntries(
        own.filter((l) => (l.line_status ?? "quoted") === "quoted").map((l) => [l.category, Number(l.amount_net)]),
      ) as Partial<Record<CostCategory, number>>;
      const status = Object.fromEntries(own.map((l) => [l.category, l.line_status ?? "quoted"])) as Partial<Record<CostCategory, BidLineStatus>>;
      const discount = b.discount_net == null ? 0 : Number(b.discount_net);
      const treatment =
        treatments.find((t) => t.bid_id === b.id) ??
        treatments.find((t) => t.vendor.trim().toLowerCase() === b.vendor.trim().toLowerCase());
      const gross = sumLines(amounts);
      return { bid: b, amounts, status, gross, discount, production: gross - discount, summary: treatment ? readSummary(treatment.summary) : null };
    })
    .filter((o) => o.gross > 0)
    .sort((a, b) => Number(b.bid.status === "awarded") - Number(a.bid.status === "awarded"));
  const rows = COST_CATEGORIES.filter((c) => options.some((o) => o.status[c] != null));
  const anyDiscount = options.some((o) => o.discount > 0);
  const allFacts: { label: string; value: (b: BidRow) => string | null }[] = [
    { label: "Director", value: (b) => b.director },
    { label: "Shoot", value: (b) => [b.shoot_country, b.shoot_days ? `${b.shoot_days} ${b.shoot_days === 1 ? "day" : "days"}` : null].filter(Boolean).join(", ") || null },
    { label: "Offer valid until", value: (b) => (b.offer_valid_until ? new Date(b.offer_valid_until).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null) },
  ];
  const facts = allFacts.filter((f) => options.some((o) => f.value(o.bid)));
  const lineText = (o: (typeof options)[number], c: CostCategory) =>
    o.status[c] === "excluded" ? "Not included" : o.status[c] === "separate" ? "Quoted separately" : o.amounts[c] != null ? money(o.amounts[c]!) : "–";
  const letter = (i: number) => String.fromCharCode(65 + i);
  const anyNotIncluded = options.some((o) => o.bid.exclusions);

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
              <div className="table-wrap section-body">
                <table className="compare">
                  <thead>
                    <tr>
                      <th scope="col"> </th>
                      {options.map((o, i) => <th key={o.bid.id} scope="col">Option {letter(i)} · {o.bid.vendor}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {facts.map((f) => (
                      <tr key={f.label} className="sheet-fact">
                        <th scope="row">{f.label}</th>
                        {options.map((o) => <td key={o.bid.id}>{f.value(o.bid) ?? "–"}</td>)}
                      </tr>
                    ))}
                    {rows.map((c) => (
                      <tr key={c}>
                        <th scope="row" style={{ fontWeight: 400 }}>{COST_CATEGORY_LABELS[c]}</th>
                        {options.map((o) => <td key={o.bid.id} className={o.status[c] && o.status[c] !== "quoted" ? "none" : undefined}>{lineText(o, c)}</td>)}
                      </tr>
                    ))}
                    <tr className="sheet-sub">
                      <th scope="row">Production costs</th>
                      {options.map((o) => <td key={o.bid.id}>{money(o.gross)}</td>)}
                    </tr>
                    {anyDiscount && (
                      <tr>
                        <th scope="row" style={{ fontWeight: 400 }}>Discount</th>
                        {options.map((o) => <td key={o.bid.id}>{o.discount > 0 ? `(${money(o.discount)})` : "–"}</td>)}
                      </tr>
                    )}
                    {anyDiscount && (
                      <tr className="sheet-sub">
                        <th scope="row">Production total</th>
                        {options.map((o) => <td key={o.bid.id}>{money(o.production)}</td>)}
                      </tr>
                    )}
                    <tr>
                      <th scope="row" style={{ fontWeight: 400 }}>Weather day</th>
                      {options.map((o) => <td key={o.bid.id} className="none">{o.bid.weather_day_net != null ? `${money(Number(o.bid.weather_day_net))}, not included` : "Not included"}</td>)}
                    </tr>
                    {agencyRows.length > 0 && (
                      <>
                        <tr className="sheet-group">
                          <th scope="row" colSpan={options.length + 1}>Additional costs, agency</th>
                        </tr>
                        {agencyRows.filter((a) => a.kind === "cost").map((a) => (
                          <tr key={a.id}>
                            <th scope="row" style={{ fontWeight: 400 }}>{a.label}</th>
                            {options.map((o) => <td key={o.bid.id}>{money(Number(a.amount_net))}</td>)}
                          </tr>
                        ))}
                        {feeTotal !== 0 && (
                          <tr>
                            <th scope="row" style={{ fontWeight: 400 }}>Agency fee and markup</th>
                            {options.map((o) => <td key={o.bid.id}>{money(feeTotal)}</td>)}
                          </tr>
                        )}
                      </>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="sheet-total">
                      <td>Total, net</td>
                      {options.map((o) => <td key={o.bid.id}>{money(o.production + agency)}</td>)}
                    </tr>
                    {job.budget_target_net != null && (
                      <tr className="sub-row">
                        <td>Against budget of {money(job.budget_target_net)}</td>
                        {options.map((o) => {
                          const left = job.budget_target_net! - (o.production + agency);
                          return <td key={o.bid.id}>{left >= 0 ? `${money(left)} under` : `${money(-left)} over`}</td>;
                        })}
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>
              {anyNotIncluded && (
                <div className="sheet-notes">
                  {options.filter((o) => o.bid.exclusions).map((o) => (
                    <p key={o.bid.id} className="small"><strong>Not included, Option {letter(options.indexOf(o))}:</strong> {o.bid.exclusions}</p>
                  ))}
                </div>
              )}
              <div className="sheet-approve">
                <span>Approved:</span><span className="sheet-line" /><span>Date:</span><span className="sheet-line short" />
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}
