"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { CONTENT_TYPES, VENDOR_STATUSES, leadSchema, mergeLeads, type JobVendorRow, type VendorLead } from "@/lib/vendors";

const str = (form: FormData, k: string) => {
  const v = form.get(k);
  return typeof v === "string" ? v : undefined;
};
const opt = (n: number) => z.string().trim().max(n).optional().transform((s) => (s ? s : null));

const vendorSchema = z.object({
  company: z.string().trim().min(1, "Name the company.").max(120, "Keep the company name under 120 characters."),
  content_type: z.enum(CONTENT_TYPES).catch("film"),
  status: z.enum(VENDOR_STATUSES).catch("considering"),
  contact_name: opt(120),
  contact_email: z
    .string()
    .trim()
    .max(254)
    .optional()
    .transform((s) => (s ? s : null))
    .refine((s) => s === null || /^[^\s<>"@]+@[^\s<>"@]+$/.test(s), "Check the email address."),
  contact_phone: opt(60),
  notes: opt(2000),
});

function readLeads(raw: string | undefined): { leads: VendorLead[]; error?: string } {
  if (!raw) return { leads: [] };
  try {
    const rows = (JSON.parse(raw) as unknown[]).filter((r) => r && typeof r === "object" && String((r as { name?: unknown }).name ?? "").trim());
    const parsed = z.array(leadSchema).max(20).safeParse(rows);
    if (!parsed.success) return { leads: [], error: "Each creative lead needs a name and a role." };
    return { leads: parsed.data };
  } catch {
    return { leads: [], error: "The creative leads could not be read. Try again." };
  }
}

// Add or change a vendor from the Vendors page.
export async function saveVendor(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const id = str(form, "id") ? uuid.safeParse(str(form, "id")) : null;
  if (id && !id.success) return { error: "Unknown vendor." };
  const parsed = vendorSchema.safeParse(Object.fromEntries(["company", "content_type", "status", "contact_name", "contact_email", "contact_phone", "notes"].map((k) => [k, str(form, k)])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };
  const { leads, error: leadError } = readLeads(str(form, "leads"));
  if (leadError) return { error: leadError, values: typed(form) };
  const row = { ...parsed.data, leads };
  const ctx = { action: "saveVendor", user: profile.id };
  if (id?.success) {
    const { data, error } = await supabase.from("job_vendors").update(row).eq("id", id.data).eq("job_id", jobId.data).select("id");
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
    if (!data?.length) return { error: "You don't have permission to change this vendor." };
  } else {
    const { error } = await supabase.from("job_vendors").insert({ ...row, job_id: jobId.data });
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
  }
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: id ? `${parsed.data.company} saved.` : `${parsed.data.company} added.` };
}

export async function deleteVendor(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) return;
  const { error } = await supabase.from("job_vendors").delete().eq("id", id.data).eq("job_id", jobId.data);
  if (error) dbError(error.message, { action: "deleteVendor", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}`, "layout");
}

// From a chat card: the same company and content type is updated, never doubled.
export async function upsertVendor(jobIdRaw: string, input: {
  company: string;
  content_type?: string;
  status?: string;
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
  leads?: VendorLead[];
  notes?: string;
}): Promise<{ ok?: string; error?: string }> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const jobId = uuid.safeParse(jobIdRaw);
  if (!jobId.success) return { error: "Unknown job." };
  const parsed = vendorSchema.safeParse({ ...input, status: input.status ?? undefined });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the card." };
  const leads = z.array(leadSchema).max(20).catch([]).parse(input.leads ?? []);
  const { data: existing } = await supabase
    .from("job_vendors")
    .select("*")
    .eq("job_id", jobId.data)
    .eq("content_type", parsed.data.content_type)
    .ilike("company", parsed.data.company.replace(/[%_\\]/g, (c) => `\\${c}`));
  const found = (existing ?? [])[0] as JobVendorRow | undefined;
  const ctx = { action: "upsertVendor", user: profile.id };
  if (found) {
    const patch = {
      status: input.status ? parsed.data.status : found.status,
      contact_name: parsed.data.contact_name ?? found.contact_name,
      contact_email: parsed.data.contact_email ?? found.contact_email,
      contact_phone: parsed.data.contact_phone ?? found.contact_phone,
      notes: parsed.data.notes ?? found.notes,
      leads: mergeLeads(found.leads ?? [], leads),
    };
    const { data, error } = await supabase.from("job_vendors").update(patch).eq("id", found.id).select("id");
    if (error) return { error: dbError(error.message, ctx) };
    if (!data?.length) return { error: "You don't have permission to change this vendor." };
  } else {
    const { error } = await supabase.from("job_vendors").insert({ ...parsed.data, leads, job_id: jobId.data });
    if (error) return { error: dbError(error.message, ctx) };
  }
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  return { ok: found ? `${found.company} updated.` : `${parsed.data.company} added.` };
}
