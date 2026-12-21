"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { aiEnabled, summarizeTreatmentPdf } from "@/lib/ai";
import { manualSummary } from "@/lib/treatments";
import { fileExtension } from "@/lib/domain";
import type { BriefRow, JobFileRow, TreatmentRow } from "@/lib/database.types";

// Treatments: a vendor's treatment file plus a neutral summary.

const AI_LIMIT = { limit: 10, windowMs: 10 * 60_000 };

function str(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  return typeof v === "string" ? v : undefined;
}

const addSchema = z.object({
  job_id: uuid,
  file_id: uuid,
  vendor: z.string().trim().min(1, "Say which production company sent it.").max(120, "Keep the name under 120 characters."),
  bid_id: z
    .string()
    .optional()
    .transform((s) => (s ? s : null))
    .refine((s) => s === null || uuid.safeParse(s).success, "Unknown bid."),
});

export async function addTreatment(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const parsed = addSchema.safeParse({
    job_id: str(form, "job_id"),
    file_id: str(form, "file_id"),
    vendor: str(form, "vendor"),
    bid_id: str(form, "bid_id"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };

  const { error } = await supabase.from("treatments").insert(parsed.data);
  if (error) {
    if (/duplicate key/i.test(error.message)) return { error: "That file is already listed as a treatment.", values: typed(form) };
    return { error: dbError(error.message, { action: "addTreatment", user: profile.id }), values: typed(form) };
  }
  revalidatePath(`/jobs/${parsed.data.job_id}/treatments`);
  return { ok: "Treatment added." };
}

export async function summarizeTreatment(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter(AI_LIMIT, "ai");
  if (limited) return { error: "That's a lot of summaries in a short time. Wait a few minutes." };
  if (!aiEnabled()) return { error: "AI summaries are switched off on this site. Write the summary by hand below." };
  const id = uuid.safeParse(str(form, "id"));
  if (!id.success) return { error: "Unknown treatment." };

  // Reading through the person's own session: if they can't see it, neither can we.
  const { data: tData } = await supabase.from("treatments").select("*").eq("id", id.data).maybeSingle();
  if (!tData) return { error: "Unknown treatment." };
  const treatment = tData as TreatmentRow;
  const { data: canEdit } = await supabase.rpc("can_edit_job", { p_job_id: treatment.job_id });
  if (!canEdit) return { error: "Only producers can write summaries on this job." };

  const { data: fData } = await supabase.from("job_files").select("*").eq("id", treatment.file_id).maybeSingle();
  const file = fData as JobFileRow | null;
  if (!file) return { error: "The treatment file is gone." };
  if (fileExtension(file.name) !== "pdf") return { error: "AI summaries work with PDF treatments. Upload a PDF version, or write the summary by hand." };

  const { data: blob, error: dlError } = await supabase.storage.from("job-files").download(file.storage_path);
  if (dlError || !blob) return { error: "The treatment file couldn't be opened." };

  const { data: briefData } = await supabase
    .from("briefs")
    .select("*")
    .eq("job_id", treatment.job_id)
    .in("kind", ["creative_brief", "production_brief"])
    .order("version", { ascending: false });
  const briefs = (briefData ?? []) as BriefRow[];
  const latest = (kind: BriefRow["kind"]) => briefs.find((b) => b.kind === kind)?.body ?? null;

  const result = await summarizeTreatmentPdf({
    pdf: new Uint8Array(await blob.arrayBuffer()),
    vendor: treatment.vendor,
    creativeBrief: latest("creative_brief"),
    productionBrief: latest("production_brief"),
  });
  if ("error" in result) return { error: result.error };

  const { error } = await supabase
    .from("treatments")
    .update({ summary: result.summary, summary_source: "ai" })
    .eq("id", treatment.id);
  if (error) return { error: dbError(error.message, { action: "summarizeTreatment", user: profile.id }) };

  revalidatePath(`/jobs/${treatment.job_id}/treatments`);
  return { ok: "Summary written. Read it through before it goes to the client." };
}

const manualSchema = z.object({
  id: uuid,
  job_id: uuid,
  logline: z.string().trim().min(1, "Write a line on what the film is.").max(400, "Keep the first line under 400 characters."),
  approach: z.string().trim().max(1500, "Keep the summary under 1,500 characters."),
});

// Correcting an AI summary keeps its sections; a summary from scratch is just the two fields.
export async function saveSummaryText(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const parsed = manualSchema.safeParse({
    id: str(form, "id"),
    job_id: str(form, "job_id"),
    logline: str(form, "logline"),
    approach: str(form, "approach") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };

  const { data: current } = await supabase.from("treatments").select("summary").eq("id", parsed.data.id).maybeSingle();
  const base = (current?.summary && typeof current.summary === "object" && !Array.isArray(current.summary) ? current.summary : {}) as Record<string, unknown>;
  const summary = { ...manualSummary(parsed.data.logline, parsed.data.approach), ...pick(base), logline: parsed.data.logline, approach: parsed.data.approach };

  const { error } = await supabase
    .from("treatments")
    .update({ summary, summary_source: "manual" })
    .eq("id", parsed.data.id);
  if (error) return { error: dbError(error.message, { action: "saveSummaryText", user: profile.id }), values: typed(form) };
  revalidatePath(`/jobs/${parsed.data.job_id}/treatments`);
  return { ok: "Summary saved." };
}

function pick(base: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of ["sections", "against_brief", "questions"]) if (Array.isArray(base[k])) out[k] = base[k];
  return out;
}

export async function deleteTreatment(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) redirect("/jobs");
  const { error } = await supabase.from("treatments").delete().eq("id", id.data);
  if (error) dbError(error.message, { action: "deleteTreatment", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}/treatments`);
  redirect(`/jobs/${jobId.data}/treatments`);
}
