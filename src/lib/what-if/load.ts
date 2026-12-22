import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { BidLineRow, BidRow, JobRow } from "@/lib/database.types";
import type { WhatIfBid } from "./bids";

type Client = Awaited<ReturnType<typeof createClient>>;

export function toWhatIfBid(b: Pick<BidRow, "id" | "vendor" | "director" | "shoot_city" | "shoot_country" | "shoot_days" | "discount_net">, lines: Pick<BidLineRow, "bid_id" | "category" | "amount_net" | "line_status" | "detail">[]): WhatIfBid {
  return {
    id: b.id,
    vendor: b.vendor,
    director: b.director,
    city: b.shoot_city || b.shoot_country || null,
    days: b.shoot_days == null ? null : Number(b.shoot_days),
    discount: Number(b.discount_net ?? 0),
    lines: lines
      .filter((l) => l.bid_id === b.id)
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
