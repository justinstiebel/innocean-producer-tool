import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { personName } from "@/lib/domain";
import { costsOf } from "@/lib/job-rules";
import { monthOf, type Booking, type RevenueJob } from "@/lib/revenue";
import type {
  AgencyCostRow,
  BidLineRow,
  BidRow,
  FreelancerBookingRow,
  FreelancerRow,
  JobMemberRow,
  JobRow,
  ProfileRow,
  TimingRow,
} from "@/lib/database.types";

type Client = Awaited<ReturnType<typeof createClient>>;

export type RevenueData = { jobs: RevenueJob[]; freelancers: FreelancerRow[]; bookings: Booking[]; jobOptions: { id: string; label: string }[] };

// Jobs still running, plus those closed in the last 15 months.
export async function loadRevenue(supabase: Client): Promise<RevenueData> {
  const since = new Date(Date.now() - 456 * 86_400_000).toISOString();
  const [jobs, members, profiles, bids, lines, costs, deliveries, freelancers, bookings] = await Promise.all([
    supabase.from("jobs").select("*").or(`status.neq.closed,updated_at.gte.${since}`).order("created_at", { ascending: false }).limit(500),
    supabase.from("job_members").select("*").eq("role", "producer"),
    supabase.from("profiles").select("*"),
    supabase.from("bids").select("*"),
    supabase.from("bid_lines").select("*"),
    supabase.from("agency_costs").select("*"),
    supabase.from("timings").select("job_id, starts_at").eq("kind", "delivery").order("starts_at", { ascending: false }),
    supabase.from("freelancers").select("*").order("name"),
    supabase.from("freelancer_bookings").select("*").order("starts_on", { ascending: false }),
  ]);

  const by = <T extends { job_id: string }>(rows: unknown[] | null) => {
    const m = new Map<string, T[]>();
    for (const r of (rows ?? []) as T[]) m.set(r.job_id, [...(m.get(r.job_id) ?? []), r]);
    return (id: string) => m.get(id) ?? [];
  };
  const memberOf = by<JobMemberRow>(members.data);
  const bidOf = by<BidRow>(bids.data);
  const lineOf = by<BidLineRow>(lines.data);
  const costOf = by<AgencyCostRow>(costs.data);
  const delivery = new Map<string, string>();
  for (const t of (deliveries.data ?? []) as Pick<TimingRow, "starts_at">[] & { job_id: string }[]) if (!delivery.has(t.job_id)) delivery.set(t.job_id, t.starts_at);
  const people = new Map(((profiles.data ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));
  const freelancerRows = (freelancers.data ?? []) as FreelancerRow[];
  const freelancerName = new Map(freelancerRows.map((f) => [f.id, f.name]));
  const jobRows = (jobs.data ?? []) as JobRow[];
  const jobTitle = new Map(jobRows.map((j) => [j.id, j.title]));

  const allBookings: Booking[] = ((bookings.data ?? []) as FreelancerBookingRow[]).map((b) => ({
    id: b.id,
    freelancer: freelancerName.get(b.freelancer_id) ?? "Freelancer",
    freelancerId: b.freelancer_id,
    jobId: b.job_id,
    jobTitle: jobTitle.get(b.job_id) ?? "a closed job",
    startsOn: b.starts_on,
    endsOn: b.ends_on,
    daysSold: Number(b.days_sold),
    daysWorked: b.days_worked == null ? null : Number(b.days_worked),
    buyRate: Number(b.buy_rate),
    sellRate: Number(b.sell_rate),
  }));

  const out: RevenueJob[] = jobRows.map((job) => {
    const { cmp, basis } = costsOf({
      job,
      members: [],
      briefs: [],
      bids: bidOf(job.id),
      lines: lineOf(job.id),
      costs: [],
      treatments: [],
      timings: [],
      buyouts: [],
      proposals: [],
      lastActivityAt: job.updated_at,
    });
    const cheapest = cmp.bids.filter((b) => b.status !== "declined" && b.total > 0).sort((a, b) => a.total - b.total)[0];
    const vendorCost = basis ? basis.total : cheapest ? cheapest.total : null;
    return {
      id: job.id,
      number: job.job_number,
      title: job.title,
      status: job.status,
      producers: memberOf(job.id).map((m) => people.get(m.user_id) ?? "Someone"),
      clientPrice: job.client_price_net == null ? null : Number(job.client_price_net),
      vendorCost,
      // A vendor's own lines count only for the vendor the cost is based on.
      lines: costOf(job.id).filter((c) => !c.bid_id || c.bid_id === (basis ?? cheapest)?.id).map((c) => ({ kind: c.kind, amount: Number(c.amount_net) })),
      bookings: allBookings.filter((b) => b.jobId === job.id),
      month: monthOf(delivery.get(job.id) ?? job.created_at),
    };
  });

  return {
    jobs: out,
    freelancers: freelancerRows,
    bookings: allBookings,
    jobOptions: jobRows.filter((j) => j.status !== "closed").map((j) => ({ id: j.id, label: `${j.job_number ?? ""} ${j.title}`.trim() })),
  };
}
