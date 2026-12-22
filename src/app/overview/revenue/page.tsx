import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Trash2 } from "lucide-react";
import { AddBookingForm, AddFreelancerForm, DaysWorkedForm } from "@/components/RevenueForms";
import { deleteBooking } from "@/app/overview/revenue-actions";
import { whatIfHref } from "@/lib/what-if/areas";
import { requireUser } from "@/lib/session";
import { todayIso } from "@/lib/buyouts";
import { STATUS_LABELS, formatMoney, seesAllJobs } from "@/lib/domain";
import { loadPortfolio } from "@/lib/overview-data";
import { teamLoad } from "@/lib/portfolio";
import { bookingMargin, freelanceFlags, revenueOf, summarise } from "@/lib/revenue";
import { loadRevenue } from "@/lib/revenue-data";

export const instant = false;

const eur = (n: number) => formatMoney(n, "EUR");
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });

// Department revenue, for heads of production and admins: what the team
// earns for the agency, booked and expected, and freelancer margins.
export default async function RevenuePage() {
  const { supabase, profile } = await requireUser();
  if (!seesAllJobs(profile)) notFound();

  const today = todayIso();
  const [data, portfolio] = await Promise.all([loadRevenue(supabase), loadPortfolio(supabase, profile.id)]);
  const sum = summarise(data.jobs);
  const withRoom = teamLoad(portfolio.jobs, today, portfolio.people).filter((l) => l.tone === "good").map((l) => l.name);
  const openBookings = data.bookings.filter((b) => !b.endsOn || b.endsOn >= today);
  const flags = freelanceFlags(data.bookings, openBookings.length ? withRoom : []);
  const maxMonth = Math.max(1, ...sum.byMonth.map((m) => Math.abs(m.booked) + Math.abs(m.expected)));
  const rows = data.jobs.map((j) => ({ j, r: revenueOf(j) })).sort((a, b) => b.r.total - a.r.total);

  return (
    <div className="stack-lg revenue">
      <div className="page-head">
        <h1>Revenue</h1>
        <p className="portfolio-headline">
          {eur(sum.booked.total)} booked on approved jobs, {eur(sum.expected.total)} expected from jobs still in brief or bidding.
        </p>
        <div className="meta">
          <span>Only heads of production and admins see this page.</span>
        </div>
      </div>

      <div className="revenue-cards">
        <div className={`rev-card ${sum.booked.total < 0 ? "tone-bad" : "tone-good"}`}>
          <span>Booked</span>
          <strong>{eur(sum.booked.total)}</strong>
          <small>Approved, working, wrapped and complete jobs</small>
        </div>
        <div className="rev-card">
          <span>Expected</span>
          <strong>{eur(sum.expected.total)}</strong>
          <small>If the jobs in bidding go ahead as bid</small>
        </div>
        <div className="rev-card">
          <span>Markups and fees</span>
          <strong>{eur(sum.booked.markups)}</strong>
          <small>Booked; {eur(sum.expected.markups)} expected</small>
        </div>
        <div className={`rev-card ${sum.booked.savings < 0 ? "tone-bad" : ""}`}>
          <span>Savings kept</span>
          <strong>{eur(sum.booked.savings)}</strong>
          <small>{sum.booked.savings < 0 ? "Jobs cost more than the client pays" : "Client price above vendor cost"}</small>
        </div>
        <div className={`rev-card ${flags.some((f) => f.tone === "bad") ? "tone-bad" : ""}`}>
          <span>Freelance margin</span>
          <strong>{eur(sum.booked.freelance + sum.expected.freelance)}</strong>
          <small>Sell rate minus buy rate, all bookings</small>
        </div>
      </div>

      {flags.length > 0 && (
        <section aria-labelledby="flags-h" className="portfolio-band">
          <h2 id="flags-h" className="band-title tone-bad">Worth a look</h2>
          <ul className="rev-flags">
            {flags.map((f, i) => (
              <li key={i} className={f.tone}>
                <AlertTriangle size={14} aria-hidden="true" /> {f.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="month-h" className="portfolio-band">
        <h2 id="month-h" className="band-title">By month</h2>
        <p className="band-sub">When the money lands: the job’s delivery date, or when it started if there is none yet.</p>
        {sum.byMonth.length === 0 ? (
          <p className="band-empty">No jobs yet.</p>
        ) : (
          <ul className="rev-months">
            {sum.byMonth.map((m) => (
              <li key={m.month}>
                <span className="rev-month">{monthLabel(m.month)}</span>
                <span className="rev-bar" aria-hidden="true">
                  <i className="booked" style={{ width: `${(Math.max(0, m.booked) / maxMonth) * 100}%` }} />
                  <i className="expected" style={{ width: `${(Math.max(0, m.expected) / maxMonth) * 100}%` }} />
                </span>
                <span className="money">{eur(m.booked)}</span>
                <span className="money faint">{m.expected ? `+ ${eur(m.expected)}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="faint small rev-legend"><i className="booked" /> booked <i className="expected" /> expected</p>
      </section>

      <section aria-labelledby="prod-h" className="portfolio-band">
        <h2 id="prod-h" className="band-title">By producer</h2>
        <p className="band-sub">Shared jobs are split evenly between their producers.</p>
        <div className="table-wrap">
          <table className="rev-table">
            <thead>
              <tr><th>Producer</th><th>Jobs</th><th className="money">Booked</th><th className="money">Expected</th></tr>
            </thead>
            <tbody>
              {sum.byProducer.map((p) => (
                <tr key={p.name}>
                  <td>{p.name}</td>
                  <td>{p.jobs}</td>
                  <td className={`money${p.booked < 0 ? " bad-text" : ""}`}>{eur(p.booked)}</td>
                  <td className="money faint">{eur(p.expected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="jobs-h" className="portfolio-band">
        <h2 id="jobs-h" className="band-title">By job</h2>
        <p className="band-sub">Savings = client price − vendor cost − pass-through costs − markups and fees. Set the client price in the job’s details.</p>
        <div className="table-wrap">
          <table className="rev-table">
            <thead>
              <tr>
                <th>Job</th><th>Stage</th><th className="money">Client price</th><th className="money">Vendor cost</th>
                <th className="money">Markups</th><th className="money">Savings</th><th className="money">Freelance</th><th className="money">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ j, r }) => (
                <tr key={j.id}>
                  <td>
                    <Link href={`/jobs/${j.id}/bids`}>{j.title}</Link>
                    <span className="faint small"> {j.number} · <Link href={whatIfHref(j.id, "margin")}>What if…</Link></span>
                    {r.note && <div className="faint small">{r.note}</div>}
                  </td>
                  <td>{STATUS_LABELS[j.status]}{r.booked ? "" : " (expected)"}</td>
                  <td className="money">{j.clientPrice == null ? "–" : eur(j.clientPrice)}</td>
                  <td className="money">{j.vendorCost == null ? "–" : eur(j.vendorCost)}</td>
                  <td className="money">{eur(r.markups)}</td>
                  <td className={`money${r.savings < 0 ? " bad-text" : ""}`}>{eur(r.savings)}</td>
                  <td className="money">{eur(r.freelance)}</td>
                  <td className={`money strong${r.total < 0 ? " bad-text" : ""}`}>{eur(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="freelancers" aria-labelledby="fl-h" className="portfolio-band">
        <h2 id="fl-h" className="band-title">Freelance producers</h2>
        <p className="band-sub">Bought at one day rate, sold to the client at another. Rates are copied onto each booking.</p>
        {data.freelancers.length > 0 && (
          <div className="table-wrap">
            <table className="rev-table">
              <thead>
                <tr><th>Name</th><th className="money">Buy / day</th><th className="money">Sell / day</th><th className="money">Margin / day</th></tr>
              </thead>
              <tbody>
                {data.freelancers.map((f) => {
                  const m = Number(f.sell_rate) - Number(f.buy_rate);
                  return (
                    <tr key={f.id}>
                      <td>{f.name}{!f.active && <span className="faint small"> (inactive)</span>}</td>
                      <td className="money">{eur(Number(f.buy_rate))}</td>
                      <td className="money">{eur(Number(f.sell_rate))}</td>
                      <td className={`money${m <= 0 ? " bad-text" : ""}`}>
                        {eur(m)} {Number(f.buy_rate) > 0 && <span className="faint small">({Math.round((m / Number(f.buy_rate)) * 100)}%)</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <details className="inset">
          <summary>Add a freelancer</summary>
          <AddFreelancerForm />
        </details>
      </section>

      <section id="bookings" aria-labelledby="bk-h" className="portfolio-band">
        <h2 id="bk-h" className="band-title">Bookings</h2>
        {data.bookings.length === 0 ? (
          <p className="band-empty">No freelancers booked yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="rev-table">
              <thead>
                <tr><th>Freelancer</th><th>Job</th><th>Dates</th><th>Days sold</th><th>Days worked</th><th className="money">Margin</th><th /></tr>
              </thead>
              <tbody>
                {data.bookings.map((b) => {
                  const m = bookingMargin(b);
                  const over = b.daysWorked != null && b.daysWorked > b.daysSold;
                  return (
                    <tr key={b.id}>
                      <td>{b.freelancer}</td>
                      <td><Link href={`/jobs/${b.jobId}`}>{b.jobTitle}</Link></td>
                      <td className="small">{b.startsOn ?? "–"}{b.endsOn ? ` to ${b.endsOn}` : ""}</td>
                      <td>{b.daysSold}</td>
                      <td className={over ? "warn-text" : undefined}>
                        <DaysWorkedForm id={b.id} value={b.daysWorked} label={`${b.freelancer} on ${b.jobTitle}`} />
                      </td>
                      <td className={`money${m <= 0 ? " bad-text" : ""}`}>{eur(m)}</td>
                      <td>
                        <form action={deleteBooking}>
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className="quiet danger icon-only" aria-label={`Remove booking: ${b.freelancer} on ${b.jobTitle}`}>
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <details className="inset" open={data.freelancers.length > 0 && data.bookings.length === 0}>
          <summary>Book a freelancer on a job</summary>
          <AddBookingForm
            freelancers={data.freelancers.filter((f) => f.active).map((f) => ({ id: f.id, name: f.name, buy: Number(f.buy_rate), sell: Number(f.sell_rate) }))}
            jobs={data.jobOptions}
          />
        </details>
      </section>
    </div>
  );
}
