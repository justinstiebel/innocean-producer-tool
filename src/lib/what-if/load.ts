import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { costsOf } from "@/lib/job-rules";
import { splitSections } from "@/lib/sheet";
import type { AgencyCostRow, BidLineRow, BidRow, BuyoutProposalRow, BuyoutRow, FreelancerBookingRow, JobRow } from "@/lib/database.types";
import type { WhatIfBid } from "./bids";
import type { MarginBase } from "./margin";
import { monthsBetween, type Right } from "./usage";

type Client = Awaited<ReturnType<typeof createClient>>;

export function toWhatIfBid(b: Pick<BidRow, "id" | "vendor" | "director" | "shoot_city" | "shoot_country" | "shoot_days" | "discount_net" | "dop" | "shoot_format" | "weather_day_net">, lines: Pick<BidLineRow, "bid_id" | "category" | "amount_net" | "line_status" | "detail">[]): WhatIfBid {
  return {
    id: b.id,
    vendor: b.vendor,
    director: b.director,
    city: b.shoot_city || b.shoot_country || null,
    days: b.shoot_days == null ? null : Number(b.shoot_days),
    discount: Number(b.discount_net ?? 0),
    dop: b.dop,
    format: b.shoot_format,
    weatherDay: b.weather_day_net == null ? null : Number(b.weather_day_net),
    lines: splitSections(lines.filter((l) => l.bid_id === b.id))
      .map((l) => ({ category: l.category, amount: Number(l.amount_net), status: l.line_status ?? "quoted", detail: l.detail })),
  };
}

// Bids on other jobs this person may see, shot in a recorded city, in the
// same currency. Real figures for cities nobody bid on this time.
export async function loadPastCityBids(supabase: Client, job: Pick<JobRow, "id" | "currency">): Promise<WhatIfBid[]> {
  const { data } = await supabase
    .from("bids")
    .select("*")
    .neq("job_id", job.id)
    .eq("currency", job.currency)
    .eq("kind", "main")
    .neq("status", "invited")
    .not("shoot_city", "is", null)
    .order("created_at", { ascending: false })
    .limit(60);
  const bids = (data ?? []) as BidRow[];
  if (!bids.length) return [];
  const [{ data: lineData }, { data: jobData }] = await Promise.all([
    supabase.from("bid_lines").select("*").in("bid_id", bids.map((b) => b.id)),
    supabase.from("jobs").select("id, job_number, title").in("id", [...new Set(bids.map((b) => b.job_id))]),
  ]);
  const lines = (lineData ?? []) as BidLineRow[];
  const jobs = new Map(((jobData ?? []) as Pick<JobRow, "id" | "job_number" | "title">[]).map((j) => [j.id, j.job_number ?? j.title]));
  return bids.map((b) => ({ ...toWhatIfBid(b, lines), past: { job: jobs.get(b.job_id) ?? "Another job", year: (b.received_on ?? b.created_at).slice(0, 4) } }));
}

// Rights in the tracker, plus the ones offered in bids and not decided yet.
// Rights in another currency can't be added up here, so they are only counted.
export async function loadRights(supabase: Client, job: Pick<JobRow, "id" | "currency">): Promise<{ rights: Right[]; otherCurrency: number }> {
  const [{ data: tracked }, { data: offered }, { data: bids }] = await Promise.all([
    supabase.from("buyouts").select("*").eq("job_id", job.id).order("created_at"),
    supabase.from("buyout_proposals").select("*").eq("job_id", job.id).eq("status", "proposed").eq("verdict", "buyout").order("created_at"),
    supabase.from("bids").select("id, vendor, status, currency").eq("job_id", job.id),
  ]);
  const bidOf = new Map(((bids ?? []) as Pick<BidRow, "id" | "vendor" | "status" | "currency">[]).map((b) => [b.id, b]));
  const inTracker = ((tracked ?? []) as BuyoutRow[]).filter((b) => b.currency === job.currency);
  // A follow-up offer replaces a right that is already in the tracker, so it isn't a second one.
  const open = ((offered ?? []) as BuyoutProposalRow[]).filter((p) => !p.replaces_buyout_id && bidOf.get(p.bid_id)?.status !== "declined");
  const offers = open.filter((p) => bidOf.get(p.bid_id)?.currency === job.currency);
  return {
    rights: [
      ...inTracker.map((b) => ({ id: b.id, name: b.name, kind: b.kind, bidId: null, from: null, fee: b.fee == null ? null : Number(b.fee), media: b.media, territories: b.territories, months: monthsBetween(b.starts_on, b.ends_on), endless: !b.ends_on, terms: b.extension_terms })),
      ...offers.map((p) => ({ id: p.id, name: p.name, kind: p.kind, bidId: p.bid_id, from: bidOf.get(p.bid_id)?.vendor ?? null, fee: p.fee == null ? null : Number(p.fee), media: p.media, territories: p.territories, months: p.term_months ?? monthsBetween(p.starts_on, p.ends_on), endless: false, terms: p.renewal_terms })),
    ],
    otherCurrency: (tracked ?? []).length - inTracker.length + open.length - offers.length,
  };
}

// The same figures as Management > Revenue uses for this job. Heads and admins only.
export async function loadMargin(supabase: Client, job: JobRow): Promise<MarginBase> {
  const [{ data: bids }, { data: lines }, { data: costs }, { data: bookings }] = await Promise.all([
    supabase.from("bids").select("*").eq("job_id", job.id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", job.id),
    supabase.from("agency_costs").select("*").eq("job_id", job.id).order("position"),
    supabase.from("freelancer_bookings").select("*").eq("job_id", job.id),
  ]);
  const { cmp } = costsOf({
    job,
    members: [],
    briefs: [],
    bids: ((bids ?? []) as BidRow[]).filter((b) => b.currency === job.currency),
    lines: (lines ?? []) as BidLineRow[],
    costs: [],
    treatments: [],
    timings: [],
    buyouts: [],
    proposals: [],
    lastActivityAt: job.updated_at,
  });
  return {
    status: job.status,
    clientPrice: job.client_price_net == null ? null : Number(job.client_price_net),
    vendors: cmp.bids.filter((b) => b.status !== "declined" && b.total > 0).map((b) => ({ id: b.id, name: b.vendor, total: b.total, awarded: b.status === "awarded" })),
    lines: ((costs ?? []) as AgencyCostRow[]).map((c) => ({ label: c.label, kind: c.kind, amount: Number(c.amount_net), percent: c.unit === "percent" ? Number(c.quantity) : null, bidId: c.bid_id })),
    bookings: ((bookings ?? []) as FreelancerBookingRow[]).map((b) => ({ id: b.id, freelancer: "", freelancerId: b.freelancer_id, jobId: job.id, jobTitle: job.title, startsOn: b.starts_on, endsOn: b.ends_on, daysSold: Number(b.days_sold), daysWorked: b.days_worked == null ? null : Number(b.days_worked), buyRate: Number(b.buy_rate), sellRate: Number(b.sell_rate) })),
  };
}
