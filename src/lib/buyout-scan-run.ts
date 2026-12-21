import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { findBuyoutsInBid } from "@/lib/ai";
import { toProposals } from "@/lib/buyout-scan";
import { fileExtension } from "@/lib/domain";
import type { BidLineRow, BidRow, BuyoutRow, JobFileRow } from "@/lib/database.types";

type Client = Awaited<ReturnType<typeof createClient>>;

export type ScanOutcome = { found: number; total: number } | { error: string };

// Reads one bid for buyouts with the person's own rights, then replaces the
// bid's open AI proposals with the new ones. Decided proposals stay.
export async function runBuyoutScan(supabase: Client, bidId: string): Promise<ScanOutcome> {
  const { data: bidData } = await supabase.from("bids").select("*").eq("id", bidId).maybeSingle();
  if (!bidData) return { error: "Unknown bid." };
  const bid = bidData as BidRow;

  const [{ data: lineData }, { data: buyData }, { data: parentData }, { data: fileData }] = await Promise.all([
    supabase.from("bid_lines").select("*").eq("bid_id", bid.id),
    supabase.from("buyouts").select("id, kind, name, media, territories, starts_on, ends_on").eq("job_id", bid.job_id),
    bid.follows_bid_id
      ? supabase.from("bids").select("vendor").eq("id", bid.follows_bid_id).maybeSingle()
      : Promise.resolve({ data: null }),
    bid.file_id ? supabase.from("job_files").select("*").eq("id", bid.file_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const file = fileData as JobFileRow | null;
  let pdf: Uint8Array | null = null;
  if (file && fileExtension(file.name) === "pdf") {
    const { data: blob } = await supabase.storage.from("job-files").download(file.storage_path);
    if (blob) pdf = new Uint8Array(await blob.arrayBuffer());
  }
  const lines = ((lineData ?? []) as BidLineRow[]).map((l) => ({ category: l.category, amount: Number(l.amount_net), note: l.note }));
  if (!pdf && !lines.length && !bid.notes) return { error: "There's nothing to read yet. Upload the bid as a PDF or enter its figures." };

  const existing = (buyData ?? []) as Pick<BuyoutRow, "id" | "kind" | "name" | "media" | "territories" | "starts_on" | "ends_on">[];
  const result = await findBuyoutsInBid(pdf, {
    vendor: bid.vendor,
    currency: bid.currency,
    followUpOf: (parentData as { vendor: string } | null)?.vendor ?? null,
    lines,
    notes: bid.notes,
    existing,
    hasFile: Boolean(pdf),
  });
  if ("error" in result) return result;

  const rows = toProposals(result.scan, bid.id, new Set(existing.map((b) => b.id)));
  const del = await supabase.from("buyout_proposals").delete().eq("bid_id", bid.id).eq("status", "proposed").eq("source", "ai");
  if (del.error) return { error: "The old suggestions couldn't be cleared." };
  if (rows.length) {
    const ins = await supabase.from("buyout_proposals").insert(rows);
    if (ins.error) {
      console.error(JSON.stringify({ db_error: ins.error.message, action: "buyoutScan", bid: bid.id }));
      return { error: "The suggestions couldn't be saved." };
    }
  }
  return { found: rows.length, total: result.scan.lines.length };
}
