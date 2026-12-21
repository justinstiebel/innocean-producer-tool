"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { BUYOUT_KINDS, addMonths, isMedium } from "@/lib/buyouts";
import { parseAmount } from "@/lib/domain";
import type { BuyoutKind } from "@/lib/database.types";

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
  territories: z.string().max(200, "Keep the territories under 200 characters."),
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

  const id = str(form, "id");
  if (id) {
    if (!uuid.safeParse(id).success) return { error: "Unknown buyout.", values: typed(form) };
    const { error } = await supabase.from("buyouts").update(row).eq("id", id).eq("job_id", d.job_id);
    if (error) return { error: dbError(error.message, { action: "updateBuyout", user: profile.id }), values: typed(form) };
  } else {
    const { error } = await supabase.from("buyouts").insert({ job_id: d.job_id, ...row });
    if (error) return { error: dbError(error.message, { action: "addBuyout", user: profile.id }), values: typed(form) };
  }

  revalidatePath(`/jobs/${d.job_id}/buyouts`);
  revalidatePath("/buyouts");
  return { ok: id ? "Saved." : "Added to the buyouts." };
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
