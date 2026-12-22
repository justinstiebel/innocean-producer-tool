"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { BUYOUT_KINDS, addMonths, isMedium } from "@/lib/buyouts";
import { aiEnabled } from "@/lib/ai";
import { runBuyoutScan } from "@/lib/buyout-scan-run";
import { parseAmount } from "@/lib/domain";
import type { BuyoutKind, BuyoutProposalRow } from "@/lib/database.types";

const AI_LIMIT = { limit: 10, windowMs: 10 * 60_000 };

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date.");

const schema = z.object({
  job_id: uuid,
  kind: z.enum(BUYOUT_KINDS as [BuyoutKind, ...BuyoutKind[]]),
  name: z.string().min(1, "Name the person, track or footage.").max(160, "Keep the name under 160 characters."),
  holder: z.string().max(160, "Keep the agency or rights holder under 160 characters."),
  territories: z.string().max(2000, "Keep the territories under 2,000 characters."),
  starts_on: date,
  extension_terms: z.string().max(500, "Keep the extension terms under 500 characters."),
  notes: z.string().max(2000, "Keep the notes under 2,000 characters."),
});

// Reads the end of the period: a date, a number of months, or no end.
function readEnd(form: FormData, startsOn: string): { ends_on: string | null } | { error: string } {
  const mode = str(form, "period") || "months";
  if (mode === "none") return { ends_on: null };
  if (mode === "months") {
    const months = Number(str(form, "months"));
    if (!Number.isInteger(months) || months < 1 || months > 240) return { error: "Enter the length in whole months (1 to 240)." };
    return { ends_on: addMonths(startsOn, months) };
  }
  const end = str(form, "ends_on");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return { error: "Pick an end date." };
  if (end < startsOn) return { error: "It ends before it starts." };
  return { ends_on: end };
}

function readFee(raw: string): number | null | { error: string } {
  const n = parseAmount(raw);
  if (n === null) return null;
  if (!Number.isFinite(n) || n < 0 || n >= 1e10) return { error: "The fee should be a number, e.g. 12.000." };
  return n;
}

export async function saveBuyout(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };

  const parsed = schema.safeParse({
    job_id: str(form, "job_id"),
    kind: str(form, "kind") || "actor",
    name: str(form, "name"),
    holder: str(form, "holder"),
    territories: str(form, "territories"),
    starts_on: str(form, "starts_on"),
    extension_terms: str(form, "extension_terms"),
    notes: str(form, "notes"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };
  const d = parsed.data;

  const end = readEnd(form, d.starts_on);
  if ("error" in end) return { error: end.error, values: typed(form) };
  const fee = readFee(str(form, "fee"));
  if (fee !== null && typeof fee === "object") return { error: fee.error, values: typed(form) };

  const media = form.getAll("media").filter((m): m is string => typeof m === "string" && isMedium(m));
  const fileRaw = str(form, "file_id");
  if (fileRaw && !uuid.safeParse(fileRaw).success) return { error: "Unknown contract file.", values: typed(form) };

  const { data: job } = await supabase.from("jobs").select("currency").eq("id", d.job_id).maybeSingle();
  if (!job) return { error: "You don't have permission to do that on this job.", values: typed(form) };

  const row = {
    kind: d.kind,
    name: d.name,
    holder: d.holder || null,
    media: media.includes("all") ? ["all"] : media,
    territories: d.territories || null,
    starts_on: d.starts_on,
    ends_on: end.ends_on,
    fee,
    currency: (job as { currency: string }).currency,
    extension_terms: d.extension_terms || null,
    notes: d.notes || null,
    file_id: fileRaw || null,
  };

  // Accepting a proposal: the bid it came from goes with it, and a follow-up
  // that changes an existing buyout updates that one instead of adding another.
  const proposalRaw = str(form, "proposal_id");
  let proposal: BuyoutProposalRow | null = null;
  if (proposalRaw) {
    if (!uuid.safeParse(proposalRaw).success) return { error: "Unknown suggestion.", values: typed(form) };
    const { data } = await supabase.from("buyout_proposals").select("*").eq("id", proposalRaw).eq("job_id", d.job_id).maybeSingle();
    proposal = data as BuyoutProposalRow | null;
    if (!proposal || proposal.status !== "proposed") return { error: "That suggestion has already been decided." };
  }

  const id = str(form, "id") || proposal?.replaces_buyout_id || "";
  let buyoutId = id;
  if (id) {
    if (!uuid.safeParse(id).success) return { error: "Unknown buyout.", values: typed(form) };
    const update = proposal ? { ...row, bid_id: proposal.bid_id } : row;
    const { error } = await supabase.from("buyouts").update(update).eq("id", id).eq("job_id", d.job_id);
    if (error) return { error: dbError(error.message, { action: "updateBuyout", user: profile.id }), values: typed(form) };
  } else {
    if (!proposal) return { error: "Buyouts come from a bid. Open the bid and flag the line there.", values: typed(form) };
    const { data, error } = await supabase
      .from("buyouts")
      .insert({ job_id: d.job_id, bid_id: proposal.bid_id, ...row })
      .select("id")
      .single();
    if (error) return { error: dbError(error.message, { action: "addBuyout", user: profile.id }), values: typed(form) };
    buyoutId = data.id;
  }

  if (proposal) {
    const { error } = await supabase.from("buyout_proposals").update({ status: "accepted", buyout_id: buyoutId }).eq("id", proposal.id);
    if (error) dbError(error.message, { action: "acceptProposal", user: profile.id });
  }

  revalidatePath(`/jobs/${d.job_id}`, "layout");
  revalidatePath("/buyouts");
  if (proposal) return { ok: proposal.replaces_buyout_id ? "The buyout is updated from the follow-up bid." : "Added to the buyouts." };
  return { ok: "Saved." };
}

// The assistant reads a bid and proposes its buyout lines.
export async function scanBidForBuyouts(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, limited } = await signedInWriter(AI_LIMIT, "ai");
  if (limited) return { error: "That's a lot of readings in a short time. Wait a few minutes." };
  if (!aiEnabled()) return { error: "AI reading is switched off on this site. Flag the buyout lines yourself below." };
  const bidId = uuid.safeParse(str(form, "bid_id"));
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!bidId.success || !jobId.success) return { error: "Unknown bid." };
  const { data: canEdit } = await supabase.rpc("can_edit_job", { p_job_id: jobId.data });
  if (!canEdit) return { error: "Only producers can do that on this job." };
  const result = await runBuyoutScan(supabase, bidId.data);
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  revalidatePath("/buyouts");
  if ("error" in result) return { error: result.error };
  if (!result.found) return { ok: `Read ${result.total} ${result.total === 1 ? "line" : "lines"}. No buyouts in this bid.` };
  return { ok: `Found ${result.found} ${result.found === 1 ? "line" : "lines"} to check. Accept, change or reject each one.` };
}

const flagSchema = z.object({
  job_id: uuid,
  bid_id: uuid,
  line: z.string().min(1, "Copy the line from the bid.").max(500, "Keep the line under 500 characters."),
  name: z.string().max(160, "Keep the name under 160 characters."),
  kind: z.enum(BUYOUT_KINDS as [BuyoutKind, ...BuyoutKind[]]),
});

// A producer flags a bid line as a buyout when the assistant is off or missed it.
export async function flagBuyoutLine(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const parsed = flagSchema.safeParse({
    job_id: str(form, "job_id"),
    bid_id: str(form, "bid_id"),
    line: str(form, "line"),
    name: str(form, "name"),
    kind: str(form, "kind") || "other",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };
  const d = parsed.data;
  const { error } = await supabase.from("buyout_proposals").insert({
    bid_id: d.bid_id,
    line: d.line,
    verdict: "buyout",
    reason: null,
    kind: d.kind,
    name: d.name || d.line.slice(0, 160),
    holder: null,
    media: [],
    territories: null,
    term_months: null,
    starts_on: null,
    ends_on: null,
    fee: null,
    renewal_terms: null,
    replaces_buyout_id: null,
    source: "producer",
  });
  if (error) return { error: dbError(error.message, { action: "flagBuyout", user: profile.id }), values: typed(form) };
  revalidatePath(`/jobs/${d.job_id}`, "layout");
  return { ok: "Flagged. Fill in the terms and accept it under Buyouts to check." };
}

export async function rejectProposal(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) return;
  const { error } = await supabase.from("buyout_proposals").update({ status: "rejected" }).eq("id", id.data).eq("job_id", jobId.data);
  if (error) dbError(error.message, { action: "rejectProposal", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}`, "layout");
}

export async function deleteBuyout(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) redirect("/jobs");
  const { error } = await supabase.from("buyouts").delete().eq("id", id.data).eq("job_id", jobId.data);
  if (error) dbError(error.message, { action: "deleteBuyout", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}/buyouts`);
  revalidatePath("/buyouts");
  redirect(`/jobs/${jobId.data}/buyouts`);
}
