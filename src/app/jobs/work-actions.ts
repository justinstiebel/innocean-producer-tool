"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { aiEnabled } from "@/lib/ai";
import { runBuyoutScan } from "@/lib/buyout-scan-run";
import { parseAmount } from "@/lib/domain";
import { BID_STATUSES, BRIEF_KINDS, COST_CATEGORIES } from "@/lib/costs";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import type { BidLineRow, BidLineStatus, BidLineUnit, BidStatus, BidSubLine, BriefKind, CostCategory } from "@/lib/database.types";

// Briefs, bids and agency costs. The database decides who may do what;
// these actions check the shape of what was sent.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional();

const optionalId = z
  .string()
  .optional()
  .transform((s) => (s ? s : null))
  .refine((s) => s === null || uuid.safeParse(s).success, "Unknown file.");

function str(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  return typeof v === "string" ? v : undefined;
}

function money(input: string | undefined, label: string): { value: number | null; error?: string } {
  const n = parseAmount(input ?? "");
  if (n == null) return { value: null };
  if (Number.isNaN(n) || n < 0) return { value: null, error: `${label}: enter an amount like 12500 or 12.500,00.` };
  if (n >= 1_000_000_000) return { value: null, error: `${label}: that amount is too large.` };
  return { value: n };
}

// ---------------------------------------------------------------------------
// Briefs
// ---------------------------------------------------------------------------

const briefSchema = z.object({
  job_id: uuid,
  kind: z.enum(BRIEF_KINDS as [BriefKind, ...BriefKind[]]),
  body: z.string().trim().min(1, "Write the brief, or paste it in.").max(60000, "Keep the brief under 60,000 characters."),
  change_note: optional(500),
  file_id: optionalId,
});

export async function saveBrief(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const parsed = briefSchema.safeParse({
    job_id: str(form, "job_id"),
    kind: str(form, "kind"),
    body: str(form, "body"),
    change_note: str(form, "change_note"),
    file_id: str(form, "file_id"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };

  const { data, error } = await supabase.from("briefs").insert({ ...parsed.data, body_source: "manual" }).select("version").single();
  if (error) return { error: dbError(error.message, { action: "saveBrief", user: profile.id }), values: typed(form) };

  revalidatePath(`/jobs/${parsed.data.job_id}/briefs`);
  revalidatePath(`/jobs/${parsed.data.job_id}`);
  return { ok: `Saved as version ${data.version}.` };
}

// ---------------------------------------------------------------------------
// Bids
// ---------------------------------------------------------------------------

const bidSchema = z.object({
  vendor: z.string().trim().min(1, "Name the production company.").max(120, "Keep the company name under 120 characters."),
  director: optional(120),
  executive_producer: optional(120),
  status: z.enum(BID_STATUSES as [BidStatus, ...BidStatus[]]).default("received"),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a three-letter currency like EUR.").default("EUR"),
  received_on: z
    .string()
    .optional()
    .transform((s) => (s ? s : null))
    .refine((s) => s === null || /^\d{4}-\d{2}-\d{2}$/.test(s), "Pick a date."),
  notes: optional(4000),
  file_id: optionalId,
  kind: z.enum(["main", "follow_up"]).default("main"),
  follows_bid_id: optionalId,
  shoot_city: optional(60),
  shoot_country: optional(60),
  offer_valid_until: z
    .string()
    .optional()
    .transform((s) => (s ? s : null))
    .refine((s) => s === null || /^\d{4}-\d{2}-\d{2}$/.test(s), "Valid until: pick a date."),
  discount_net: z
    .string()
    .optional()
    .transform((s) => (s ? parseAmount(s) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n < 1e9), "Discount: enter an amount like 5000."),
  weather_day_net: z
    .string()
    .optional()
    .transform((s) => (s ? parseAmount(s) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n < 1e9), "Weather day: enter an amount like 18000."),
  second_year_net: z
    .string()
    .optional()
    .transform((s) => (s ? parseAmount(s) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n < 1e9), "2nd year: enter an amount like 40000."),
  payment_terms: optional(1000),
  exclusions: optional(4000),
  dop: optional(120),
  shoot_dates: optional(80),
  shoot_format: optional(80),
  shoot_days: z
    .string()
    .optional()
    .transform((s) => (s ? Number(s.replace(",", ".")) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n <= 365), "Shoot days: a number from 0 to 365."),
}).refine((b) => b.kind === "main" || b.follows_bid_id, { message: "Pick the bid this one follows up.", path: ["follows_bid_id"] })
  .transform((b) => ({ ...b, follows_bid_id: b.kind === "main" ? null : b.follows_bid_id }));

// When a bid file arrives, read it for buyouts once the page has answered.
function scanLater(supabase: Awaited<ReturnType<typeof signedInWriter>>["supabase"], bidId: string) {
  if (!aiEnabled()) return;
  after(async () => {
    const result = await runBuyoutScan(supabase, bidId);
    if ("error" in result) console.error(JSON.stringify({ ai_error: "buyout_scan_after", bid: bidId, message: result.error }));
  });
}

function readBid(form: FormData) {
  return bidSchema.safeParse({
    vendor: str(form, "vendor"),
    director: str(form, "director"),
    executive_producer: str(form, "executive_producer"),
    status: str(form, "status") || undefined,
    currency: str(form, "currency") || undefined,
    received_on: str(form, "received_on"),
    notes: str(form, "notes"),
    file_id: str(form, "file_id"),
    kind: str(form, "kind") || undefined,
    follows_bid_id: str(form, "follows_bid_id"),
    shoot_city: str(form, "shoot_city"),
    shoot_country: str(form, "shoot_country"),
    shoot_days: str(form, "shoot_days"),
    offer_valid_until: str(form, "offer_valid_until"),
    discount_net: str(form, "discount_net"),
    weather_day_net: str(form, "weather_day_net"),
    payment_terms: str(form, "payment_terms"),
    exclusions: str(form, "exclusions"),
    second_year_net: str(form, "second_year_net"),
    dop: str(form, "dop"),
    shoot_dates: str(form, "shoot_dates"),
    shoot_format: str(form, "shoot_format"),
  });
}

// One amount per cost category, as typed in the cost grid, with how the
// vendor counts it (flat, per day, week, hour or item) and how many.
type ReadLine = { category: CostCategory; amount_net: number; note: string | null; unit: BidLineUnit; quantity: number | null; line_status: BidLineStatus; detail: BidSubLine[] | null };
const subLineSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1).max(120),
      qty: z.number().positive().lt(100000),
      rate: z.number().min(0).lt(1000000000),
      sub: z.string().regex(/^[a-k]$/).optional(),
      code: z.string().regex(/^\d{1,2}\.\d{3,4}$/).optional(),
    }),
  )
  .max(300);
// The detail lines under a section, sent by the editor as JSON. Empty rows are dropped.
function readDetail(raw: string | null): { detail: BidSubLine[] | null; error?: string } {
  if (!raw) return { detail: null };
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return { detail: null, error: "The detail lines could not be read. Try again." }; }
  const rows = Array.isArray(data) ? data.filter((r) => r && typeof r === "object" && String((r as { label?: unknown }).label ?? "").trim()) : data;
  const parsed = subLineSchema.safeParse(rows);
  if (!parsed.success) return { detail: null, error: "Each detail line needs a name, a number above 0 and a rate." };
  return { detail: parsed.data.length ? parsed.data : null };
}
const BID_LINE_UNITS: BidLineUnit[] = ["flat", "day", "week", "hour", "item"];
function readLines(form: FormData): { lines: ReadLine[]; error?: string } {
  const lines: ReadLine[] = [];
  for (const category of COST_CATEGORIES) {
    const { value, error } = money(str(form, `line_${category}`), category.replace(/_/g, " "));
    if (error) return { lines: [], error };
    const note = (str(form, `note_${category}`) ?? "").trim().slice(0, 300) || null;
    // The unit picker also says when a line is excluded or quoted separately.
    const picked = str(form, `unit_${category}`) ?? "";
    const line_status: BidLineStatus = picked === "excluded" || picked === "separate" ? picked : "quoted";
    const rawUnit = picked as BidLineUnit;
    const unit = BID_LINE_UNITS.includes(rawUnit) ? rawUnit : "flat";
    const rawQty = (str(form, `qty_${category}`) ?? "").trim().replace(",", ".");
    const qty = rawQty ? Number(rawQty) : null;
    if (qty != null && !(Number.isFinite(qty) && qty > 0 && qty < 100000)) {
      return { lines: [], error: `How many for ${category.replace(/_/g, " ")}: a number above 0.` };
    }
    const { detail, error: detailError } = readDetail(str(form, `detail_${category}`) ?? null);
    if (detailError) return { lines: [], error: `${category.replace(/_/g, " ")}: ${detailError}` };
    if (line_status !== "quoted") lines.push({ category, amount_net: 0, note, unit: "flat", quantity: null, line_status, detail: null });
    else if (detail) {
      // With detail lines, the section total is their sum.
      const sum = Math.round(detail.reduce((a, d) => a + d.qty * d.rate, 0) * 100) / 100;
      if (sum >= 1000000000) return { lines: [], error: `${category.replace(/_/g, " ")}: the detail lines add up to too much.` };
      lines.push({ category, amount_net: sum, note, unit: "flat", quantity: null, line_status, detail });
    } else if (value != null) lines.push({ category, amount_net: value, note, unit, quantity: unit === "flat" ? null : qty, line_status, detail: null });
  }
  return { lines };
}

export async function createBid(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const parsed = readBid(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };

  const { data, error } = await supabase
    .from("bids")
    .insert({ ...parsed.data, job_id: jobId.data })
    .select("id")
    .single();
  if (error) {
    if (/follow-up bid must follow/i.test(error.message)) return { error: "Pick the main bid this one follows up.", values: typed(form) };
    return { error: dbError(error.message, { action: "createBid", user: profile.id }), values: typed(form) };
  }
  if (parsed.data.file_id) scanLater(supabase, data.id);

  revalidatePath(`/jobs/${jobId.data}/bids`);
  redirect(`/jobs/${jobId.data}/bids/${data.id}?view=edit`);
}

export async function updateBid(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  const bidId = uuid.safeParse(str(form, "bid_id"));
  if (!jobId.success || !bidId.success) return { error: "Unknown bid." };
  const parsed = readBid(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };
  const { lines, error: lineError } = readLines(form);
  if (lineError) return { error: lineError, values: typed(form) };

  const ctx = { action: "updateBid", user: profile.id, bid: bidId.data };

  // Awarding one bid takes the award away from any other.
  if (parsed.data.status === "awarded") {
    const { error } = await supabase
      .from("bids")
      .update({ status: "shortlisted" })
      .eq("job_id", jobId.data)
      .eq("status", "awarded")
      .neq("id", bidId.data);
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
  }

  const { data: before } = await supabase.from("bids").select("file_id").eq("id", bidId.data).maybeSingle();
  const { data, error } = await supabase.from("bids").update(parsed.data).eq("id", bidId.data).select("id");
  if (error) {
    if (/follow-up bid must follow/i.test(error.message)) return { error: "Pick the main bid this one follows up.", values: typed(form) };
    return { error: dbError(error.message, ctx), values: typed(form) };
  }
  if (!data?.length) return { error: "You don't have permission to change this bid." };
  const newFile = Boolean(parsed.data.file_id) && parsed.data.file_id !== (before as { file_id: string | null } | null)?.file_id;

  // Replace the cost lines with what's in the grid.
  const del = await supabase.from("bid_lines").delete().eq("bid_id", bidId.data);
  if (del.error) return { error: dbError(del.error.message, ctx), values: typed(form) };
  if (lines.length) {
    const ins = await supabase
      .from("bid_lines")
      .insert(lines.map((l) => ({ ...l, bid_id: bidId.data, job_id: jobId.data })));
    if (ins.error) return { error: dbError(ins.error.message, ctx), values: typed(form) };
  }

  if (newFile) scanLater(supabase, bidId.data);
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: newFile && aiEnabled() ? "Bid saved. Reading the new file for buyouts now; refresh in a minute to see them." : "Bid saved." };
}

// Takes over the lines read from the vendor's budget PDF. They replace the
// bid's figures; what was marked excluded or quoted separately stays marked
// where the budget has nothing, and notes stay.
const budgetSchema = z.object({
  sections: z.array(z.object({ category: z.enum(COST_CATEGORIES), amount: z.number().min(0).lt(1e9), detail: subLineSchema })).max(COST_CATEGORIES.length),
  markup: z.number().min(0).lt(1e9),
  discount: z.number().min(0).lt(1e9),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export async function saveBudgetLines(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const jobId = uuid.safeParse(str(form, "job_id"));
  const bidId = uuid.safeParse(str(form, "bid_id"));
  if (!jobId.success || !bidId.success) return { error: "Unknown bid." };
  let raw: unknown;
  try { raw = JSON.parse(str(form, "budget") ?? ""); } catch { return { error: "The lines could not be read. Try again." }; }
  const parsed = budgetSchema.safeParse(raw);
  if (!parsed.success) return { error: "The lines could not be read. Try again." };
  const { sections, markup, discount, validUntil } = parsed.data;
  const ctx = { action: "saveBudgetLines", user: profile.id, bid: bidId.data };

  const [{ data: bid }, { data: current }] = await Promise.all([
    supabase.from("bids").select("offer_valid_until").eq("id", bidId.data).eq("job_id", jobId.data).maybeSingle(),
    supabase.from("bid_lines").select("*").eq("bid_id", bidId.data),
  ]);
  if (!bid) return { error: "Unknown bid." };
  const now = (current ?? []) as BidLineRow[];
  const read = [
    // With detail lines, the section total is their sum.
    ...sections.map((s) => ({ category: s.category as CostCategory, amount: s.detail.length ? Math.round(s.detail.reduce((a, d) => a + d.qty * d.rate, 0) * 100) / 100 : s.amount, detail: s.detail as BidSubLine[] | null })),
    { category: "production_fee" as CostCategory, amount: markup, detail: null },
  ].filter((s) => s.amount > 0);
  const lines = [
    ...read.map((s) => ({ category: s.category, amount_net: s.amount, detail: s.detail?.length ? s.detail : null, note: now.find((l) => l.category === s.category)?.note ?? null })),
    ...now.filter((l) => l.line_status !== "quoted" && !read.some((s) => s.category === l.category)).map((l) => ({ category: l.category, amount_net: 0, detail: null, note: l.note, line_status: l.line_status })),
  ];
  if (!read.length) return { error: "There are no amounts in this budget." };

  const { data: updated, error } = await supabase
    .from("bids")
    .update({ discount_net: discount || null, ...(validUntil && !bid.offer_valid_until ? { offer_valid_until: validUntil } : {}) })
    .eq("id", bidId.data)
    .select("id");
  if (error) return { error: dbError(error.message, ctx) };
  if (!updated?.length) return { error: "You don't have permission to change this bid." };
  const del = await supabase.from("bid_lines").delete().eq("bid_id", bidId.data);
  if (del.error) return { error: dbError(del.error.message, ctx) };
  const ins = await supabase.from("bid_lines").insert(lines.map((l) => ({ ...l, bid_id: bidId.data, job_id: jobId.data })));
  if (ins.error) {
    // Put the old figures back rather than leave the bid empty.
    if (now.length) await supabase.from("bid_lines").insert(now);
    return { error: dbError(ins.error.message, ctx) };
  }
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: "The budget's lines are in." };
}

export async function deleteBid(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const bidId = uuid.safeParse(str(form, "bid_id"));
  if (limited || !jobId.success || !bidId.success) redirect("/jobs");
  const { error } = await supabase.from("bids").delete().eq("id", bidId.data);
  if (error) {
    dbError(error.message, { action: "deleteBid", user: profile.id });
    redirect(`/jobs/${jobId.data}/bids/${bidId.data}?error=delete`);
  }
  revalidatePath(`/jobs/${jobId.data}/bids`);
  redirect(`/jobs/${jobId.data}/bids`);
}

// Marks a production company's NDA as signed (today) or not signed.
export async function setBidNda(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const bidId = uuid.safeParse(str(form, "bid_id"));
  if (limited || !jobId.success || !bidId.success) return;
  const signed = str(form, "signed") === "1";
  const { error } = await supabase
    .from("bids")
    .update({ nda_signed_on: signed ? new Date().toISOString().slice(0, 10) : null })
    .eq("id", bidId.data)
    .eq("job_id", jobId.data);
  if (error) dbError(error.message, { action: "setBidNda", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}`, "layout");
}

// The four things that change on INNOCEAN's NDA for each vendor, and when it went out.
export async function saveNda(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  const bidId = uuid.safeParse(str(form, "bid_id"));
  if (!jobId.success || !bidId.success) return { error: "Unknown bid." };
  const clip = (k: string, n: number) => ((str(form, k) ?? "").trim().slice(0, n) || null);
  const step = str(form, "step");
  const today = new Date().toISOString().slice(0, 10);
  const row: { nda_address: string | null; nda_place: string | null; nda_signatory: string | null; nda_signatory_title: string | null; nda_sent_on?: string; nda_signed_on?: string } = {
    nda_address: clip("nda_address", 500),
    nda_place: clip("nda_place", 120),
    nda_signatory: clip("nda_signatory", 120),
    nda_signatory_title: clip("nda_signatory_title", 120),
  };
  if (step === "sent") row.nda_sent_on = today;
  if (step === "signed") row.nda_signed_on = today;
  const { data, error } = await supabase.from("bids").update(row).eq("id", bidId.data).eq("job_id", jobId.data).select("id");
  if (error) return { error: dbError(error.message, { action: "saveNda", user: profile.id }), values: typed(form) };
  if (!data?.length) return { error: "You don't have permission to change this bid." };
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: step === "signed" ? "NDA signed. You can send the brief now." : step === "sent" ? "Marked as sent." : "NDA details saved." };
}

// ---------------------------------------------------------------------------
// Agency own costs
// ---------------------------------------------------------------------------

const agencyKind = (v: string | undefined): "markup" | "fee" | "cost" => (v === "markup" || v === "cost" ? v : "fee");

export async function addAgencyCost(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const label = (str(form, "label") ?? "").trim();
  if (!label) return { error: "Say what the cost is for.", values: typed(form) };
  if (label.length > 200) return { error: "Keep the description under 200 characters.", values: typed(form) };
  const { value, error: amountError } = money(str(form, "amount"), "Amount");
  if (amountError || value == null) return { error: amountError ?? "Enter the amount.", values: typed(form) };

  const kind = agencyKind(str(form, "kind"));
  const { error } = await supabase.from("agency_costs").insert({ job_id: jobId.data, label, amount_net: value, kind });
  if (error) return { error: dbError(error.message, { action: "addAgencyCost", user: profile.id }), values: typed(form) };

  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: "Added." };
}

// Edited in place on the bottom line: one row at a time, saved as you leave the field.
export async function updateAgencyCost(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (!jobId.success || !id.success) return { error: "Unknown cost." };
  const label = (str(form, "label") ?? "").trim();
  if (!label) return { error: "Say what the cost is for." };
  if (label.length > 200) return { error: "Keep the description under 200 characters." };
  const { value, error: amountError } = money(str(form, "amount"), "Amount");
  if (amountError || value == null) return { error: amountError ?? "Enter the amount." };

  const kind = agencyKind(str(form, "kind"));
  const { data, error } = await supabase.from("agency_costs").update({ label, amount_net: value, kind }).eq("id", id.data).select("id");
  if (error) return { error: dbError(error.message, { action: "updateAgencyCost", user: profile.id }) };
  if (!data?.length) return { error: "You don't have permission to change this cost." };
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: "Saved." };
}

const UNITS = ["flat", "day", "hour", "item", "percent"] as const;
type Unit = (typeof UNITS)[number];

// One line of the bottom-line sheet, added or changed. The sheet works out
// the amount (quantity x rate, or a percentage of production) as you type;
// the server checks it is a sane number.
export async function saveAgencyLine(form: FormData): Promise<{ ok?: true; id?: string; error?: string }> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const rawId = str(form, "id");
  const id = rawId ? uuid.safeParse(rawId) : null;
  if (id && !id.success) return { error: "Unknown line." };
  const label = (str(form, "label") ?? "").trim();
  if (!label) return { error: "Say what the line is for." };
  if (label.length > 200) return { error: "Keep the description under 200 characters." };
  const unit = (UNITS as readonly string[]).includes(str(form, "unit") ?? "") ? (str(form, "unit") as Unit) : "flat";
  const qty = money(str(form, "quantity") || "1", "Quantity");
  const rate = money(str(form, "rate"), "Rate");
  const amount = money(str(form, "amount"), "Amount");
  const err = qty.error ?? rate.error ?? amount.error;
  if (err) return { error: err };
  if ((qty.value ?? 1) >= 100000) return { error: "Quantity: that is too large." };
  const total = unit === "percent" || rate.value == null ? amount.value : Math.round((qty.value ?? 1) * rate.value * 100) / 100;
  if (total == null) return { error: "Enter a rate or an amount." };
  const position = Math.max(0, Math.min(9999, Number(str(form, "position")) || 0));
  const rawBid = str(form, "bid_id");
  const bid = rawBid ? uuid.safeParse(rawBid) : null;
  if (bid && !bid.success) return { error: "Unknown bid." };
  const row = { label, kind: agencyKind(str(form, "kind")), unit, quantity: qty.value ?? 1, rate: unit === "percent" ? null : rate.value, amount_net: total, position, bid_id: bid?.success ? bid.data : null };

  if (id?.success) {
    const { data, error } = await supabase.from("agency_costs").update(row).eq("id", id.data).select("id");
    if (error) return { error: dbError(error.message, { action: "saveAgencyLine", user: profile.id }) };
    if (!data?.length) return { error: "You don't have permission to change this line." };
    revalidatePath(`/jobs/${jobId.data}`, "layout");
    return { ok: true, id: id.data };
  }
  const { data, error } = await supabase.from("agency_costs").insert({ job_id: jobId.data, ...row }).select("id").single();
  if (error) return { error: dbError(error.message, { action: "saveAgencyLine", user: profile.id }) };
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: true, id: data.id };
}

export async function removeAgencyLine(form: FormData): Promise<{ ok?: true; error?: string }> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (!jobId.success || !id.success) return { error: "Unknown line." };
  const { data, error } = await supabase.from("agency_costs").delete().eq("id", id.data).select("id");
  if (error) return { error: dbError(error.message, { action: "removeAgencyLine", user: profile.id }) };
  if (!data?.length) return { error: "You don't have permission to remove this line." };
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: true };
}

export async function deleteAgencyCost(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) redirect("/jobs");
  const { error } = await supabase.from("agency_costs").delete().eq("id", id.data);
  if (error) dbError(error.message, { action: "deleteAgencyCost", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  redirect(`/jobs/${jobId.data}/bids#bottom-line`);
}
