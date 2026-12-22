import Link from "next/link";
import { notFound } from "next/navigation";
import { WhatIfBids } from "@/components/WhatIfBids";
import { WhatIfMargin } from "@/components/WhatIfMargin";
import { WhatIfTeam } from "@/components/WhatIfTeam";
import { WhatIfTiming } from "@/components/WhatIfTiming";
import { WhatIfUsage } from "@/components/WhatIfUsage";
import { todayIso } from "@/lib/buyouts";
import { loadPortfolio } from "@/lib/overview-data";
import { requireUser } from "@/lib/session";
import { canSeeCosts, seesAllJobs } from "@/lib/domain";
import { areaOf, openAreas, whatIfHref, type Sees } from "@/lib/what-if/areas";
import { loadMargin, loadPastCityBids, loadRights, toWhatIfBid } from "@/lib/what-if/load";
import type { BidLineRow, BidRow, FreelancerRow, JobRow, TimingRow } from "@/lib/database.types";

export const instant = false;

// A place to play. This page only reads: there is no action on it that
// writes to the job, and the boards keep what you try in the browser.
export default async function WhatIfPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ of?: string; city?: string; days?: string; date?: string; by?: string; mode?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: me }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const all = seesAllJobs(profile);
  const sees: Sees = { costs: canSeeCosts({ role: me?.role ?? null, isAdmin: all }), all };
  const area = areaOf(sp.of, sees);

  return (
    <div className="stack-lg what-if">
      <div className="page-head">
        <h1>What if…</h1>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">Play freely. Nothing here changes the job.</span>
        </div>
      </div>
      <nav className="segmented-links" aria-label="What to play with">
        {openAreas(sees).map((a) => (
          <Link key={a.key} href={whatIfHref(job.id, a.key)} aria-current={a.key === area ? "page" : undefined}>{a.label}</Link>
        ))}
      </nav>
      {area === "bids" && <BidsArea job={job} city={sp.city} days={sp.days} />}
      {area === "timing" && <TimingArea job={job} date={sp.date} by={sp.by} mode={sp.mode} />}
      {area === "usage" && <WhatIfUsage jobId={job.id} currency={job.currency} {...await loadRights(supabase, job)} />}
      {area === "team" && <TeamArea job={job} />}
      {area === "margin" && <WhatIfMargin jobId={job.id} currency={job.currency} base={await loadMargin(supabase, job)} />}
    </div>
  );

  async function BidsArea({ job, city, days }: { job: JobRow; city?: string; days?: string }) {
    const [{ data: bidData }, { data: lineData }, past] = await Promise.all([
      supabase.from("bids").select("*").eq("job_id", job.id).order("created_at"),
      supabase.from("bid_lines").select("*").eq("job_id", job.id),
      loadPastCityBids(supabase, job),
    ]);
    // Declined bids are out of the running; follow-ups add to a bid and have no city of their own.
    const main = ((bidData ?? []) as BidRow[]).filter((b) => b.kind !== "follow_up" && b.status !== "declined");
    const lines = (lineData ?? []) as BidLineRow[];
    const asked = Number(days);
    return (
      <WhatIfBids
        jobId={job.id}
        currency={job.currency}
        bids={main.filter((b) => b.currency === job.currency).map((b) => toWhatIfBid(b, lines))}
        past={past}
        otherCurrency={main.filter((b) => b.currency !== job.currency).map((b) => b.vendor)}
        start={{ city: city?.slice(0, 60) ?? null, days: asked > 0 && asked <= 60 ? asked : null }}
      />
    );
  }

  async function TeamArea({ job }: { job: JobRow }) {
    const [portfolio, { data }] = await Promise.all([
      loadPortfolio(supabase, profile.id),
      supabase.from("freelancers").select("*").eq("active", true).order("name"),
    ]);
    return (
      <WhatIfTeam
        jobId={job.id}
        jobs={portfolio.jobs}
        people={portfolio.people}
        freelancers={((data ?? []) as FreelancerRow[]).map((f) => ({ id: f.id, name: f.name, buy: Number(f.buy_rate), sell: Number(f.sell_rate), currency: f.currency }))}
        today={todayIso()}
      />
    );
  }

  async function TimingArea({ job, date, by, mode }: { job: JobRow; date?: string; by?: string; mode?: string }) {
    const { data } = await supabase.from("timings").select("*").eq("job_id", job.id).order("starts_at");
    const asked = Math.round(Number(by));
    return (
      <WhatIfTiming
        jobId={job.id}
        dates={((data ?? []) as TimingRow[]).map((t) => ({ id: t.id, kind: t.kind, title: t.title, starts_at: t.starts_at, ends_at: t.ends_at, all_day: t.all_day, source: t.source }))}
        start={{ anchor: date ?? null, days: asked > 0 && asked <= 90 ? asked : null, mode: mode === "longer" ? "longer" : mode === "slips" ? "slips" : null }}
      />
    );
  }
}
