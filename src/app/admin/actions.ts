"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { ACCESS_LEVELS, STATUSES, emailSchema } from "@/lib/domain";
import { logSecurityEvent } from "@/lib/security-log";
import type { JobStatus } from "@/lib/database.types";

// Admin tools. The database checks is_admin() again on every call.

async function admin() {
  const session = await signedInWriter();
  if (!session.profile.is_admin) {
    logSecurityEvent("access.denied", { action: "admin", user: session.profile.id });
  }
  return session;
}

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

const personFields = z.object({
  full_name: z.string().max(200, "Keep the name under 200 characters."),
  title: z.string().max(120, "Keep the job title under 120 characters."),
  company: z.string().max(120, "Keep the company under 120 characters."),
  phone: z.string().max(40, "Keep the phone number under 40 characters."),
});

export async function savePerson(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await admin();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const fields = personFields.safeParse({
    full_name: str(form, "full_name"),
    title: str(form, "title"),
    company: str(form, "company"),
    phone: str(form, "phone"),
  });
  if (!fields.success) return { error: fields.error.issues[0]?.message, values: typed(form) };
  const row = {
    full_name: fields.data.full_name || null,
    title: fields.data.title || null,
    company: fields.data.company || null,
    phone: fields.data.phone || null,
  };

  const id = str(form, "id");
  if (id) {
    if (!uuid.safeParse(id).success) return { error: "Unknown person." };
    const { error } = await supabase.from("people").update(row).eq("id", id);
    if (error) return { error: dbError(error.message, { action: "updatePerson", user: profile.id }), values: typed(form) };
    revalidatePath("/admin");
    return { ok: "Saved." };
  }

  const email = emailSchema.safeParse(str(form, "email"));
  if (!email.success) return { error: "Enter a valid email address.", values: typed(form) };
  const { error } = await supabase.from("people").insert({ email: email.data, ...row });
  if (error) {
    if (/duplicate key/i.test(error.message)) return { error: "That person is already saved.", values: typed(form) };
    return { error: dbError(error.message, { action: "addPerson", user: profile.id }), values: typed(form) };
  }
  if (form.get("may_sign_in") === "on" && !profile.is_admin) {
    revalidatePath("/admin");
    revalidatePath("/overview/team");
    return { ok: `Saved ${row.full_name ?? email.data}. An admin still needs to let them sign in.` };
  }
  if (form.get("may_sign_in") === "on") {
    const { error: allowError } = await supabase.rpc("admin_allow", { p_value: email.data, p_note: row.full_name });
    if (allowError) return { error: dbError(allowError.message, { action: "allow", user: profile.id }) };
  }
  revalidatePath("/admin");
  revalidatePath("/overview/team");
  return { ok: `Saved ${row.full_name ?? email.data}.` };
}

export async function deletePerson(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await admin();
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !id.success) return;
  const { error } = await supabase.from("people").delete().eq("id", id.data);
  if (error) dbError(error.message, { action: "deletePerson", user: profile.id });
  revalidatePath("/admin");
}

export async function setAdmin(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await admin();
  const user = uuid.safeParse(str(form, "user_id"));
  if (limited || !user.success) return;
  const level = str(form, "access");
  const known = ACCESS_LEVELS.find((a) => a === level);
  if (!known) return;
  const { error } = await supabase.rpc("admin_set_access", { p_user: user.data, p_access: known });
  if (error) dbError(error.message, { action: "setAdmin", user: profile.id });
  revalidatePath("/admin");
}

export async function allowSignIn(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await admin();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const value = str(form, "value").toLowerCase();
  if (!value || value.length > 254) return { error: "Enter an email address or a domain like innocean.eu.", values: typed(form) };
  const { error } = await supabase.rpc("admin_allow", { p_value: value, p_note: str(form, "note").slice(0, 200) || null });
  if (error) {
    if (/Enter an email/.test(error.message)) return { error: "Enter an email address or a domain like innocean.eu.", values: typed(form) };
    return { error: dbError(error.message, { action: "allow", user: profile.id }), values: typed(form) };
  }
  revalidatePath("/admin");
  return { ok: value.includes("@") ? `${value} can now sign in.` : `Everyone at ${value} can now sign in.` };
}

export async function disallowSignIn(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await admin();
  const value = str(form, "value");
  if (limited || !value) return;
  const { error } = await supabase.rpc("admin_disallow", { p_value: value });
  if (error) dbError(error.message, { action: "disallow", user: profile.id });
  revalidatePath("/admin");
}

export async function setJobStatus(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await admin();
  const id = uuid.safeParse(str(form, "job_id"));
  const status = z.enum(STATUSES as [JobStatus, ...JobStatus[]]).safeParse(str(form, "status"));
  if (limited || !id.success || !status.success) return;
  const { error } = await supabase.from("jobs").update({ status: status.data }).eq("id", id.data);
  if (error) dbError(error.message, { action: "setJobStatus", user: profile.id });
  revalidatePath("/admin");
  revalidatePath("/jobs");
}
