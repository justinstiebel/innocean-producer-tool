"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { FILE_KINDS, ROLES, emailSchema, firstError, readJobForm } from "@/lib/domain";
import type { FileKind, JobRole } from "@/lib/database.types";

// Every action checks the signed-in person again; the database rules
// decide what they may change.

export type FormState = { error?: string; ok?: string; values?: Record<string, string> };

// What was typed, so a form that comes back with an error keeps it.
function typed(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  form.forEach((v, k) => {
    if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  });
  return out;
}

const uuid = z.string().uuid();

function dbError(message: string): string {
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that on this job.";
  if (/duplicate key.*job_number/i.test(message)) return "There’s already a job with that number. Open it from the job list.";
  if (/at least one producer/i.test(message)) return "A job needs at least one producer.";
  return message;
}

export async function createJob(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile } = await requireUser();
  const parsed = readJobForm(form);
  if (!parsed.success) return { error: firstError(parsed.error), values: typed(form) };

  const { data, error } = await supabase
    .from("jobs")
    .insert({ ...parsed.data, created_by: profile.id })
    .select("id")
    .single();
  if (error) return { error: dbError(error.message), values: typed(form) };

  revalidatePath("/jobs");
  redirect(`/jobs/${data.id}`);
}

export async function updateJob(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "Unknown job." };
  const parsed = readJobForm(form);
  if (!parsed.success) return { error: firstError(parsed.error), values: typed(form) };

  const { data, error } = await supabase.from("jobs").update(parsed.data).eq("id", id.data).select("id");
  if (error) return { error: dbError(error.message), values: typed(form) };
  if (!data?.length) return { error: "You don't have permission to edit this job." };

  revalidatePath(`/jobs/${id.data}`);
  revalidatePath("/jobs");
  return { ok: "Saved." };
}

export async function deleteJob(form: FormData) {
  const { supabase } = await requireUser();
  const id = uuid.parse(form.get("id"));

  const { data: files } = await supabase.from("job_files").select("storage_path").eq("job_id", id);
  const { data, error } = await supabase.from("jobs").delete().eq("id", id).select("id");
  if (error || !data?.length) redirect(`/jobs/${id}?error=delete`);

  if (files?.length) {
    await supabase.storage.from("job-files").remove(files.map((f) => f.storage_path));
  }
  revalidatePath("/jobs");
  redirect("/jobs");
}

export async function addMember(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const jobId = uuid.safeParse(form.get("job_id"));
  const email = emailSchema.safeParse(form.get("email"));
  const role = z.enum(ROLES as [JobRole, ...JobRole[]]).safeParse(form.get("role"));
  if (!jobId.success) return { error: "Unknown job." };
  if (!email.success) return { error: "Enter a valid email address." };
  if (!role.success) return { error: "Pick a role." };

  const { data: person } = await supabase.from("profiles").select("id").eq("email", email.data).maybeSingle();
  if (!person) {
    return {
      error: `${email.data} hasn't signed in yet. Ask them to sign in once, then add them here.`,
    };
  }

  const { error } = await supabase
    .from("job_members")
    .insert({ job_id: jobId.data, user_id: person.id, role: role.data });
  if (error) {
    if (/duplicate key/i.test(error.message)) return { error: "They're already on this job." };
    return { error: dbError(error.message) };
  }

  revalidatePath(`/jobs/${jobId.data}`);
  return { ok: `Added ${email.data}.` };
}

export async function changeMemberRole(form: FormData) {
  const { supabase } = await requireUser();
  const jobId = uuid.parse(form.get("job_id"));
  const userId = uuid.parse(form.get("user_id"));
  const role = z.enum(ROLES as [JobRole, ...JobRole[]]).parse(form.get("role"));

  const { error } = await supabase.from("job_members").update({ role }).eq("job_id", jobId).eq("user_id", userId);
  if (error) redirect(`/jobs/${jobId}?error=team`);
  revalidatePath(`/jobs/${jobId}`);
}

export async function removeMember(form: FormData) {
  const { supabase } = await requireUser();
  const jobId = uuid.parse(form.get("job_id"));
  const userId = uuid.parse(form.get("user_id"));

  const { error } = await supabase.from("job_members").delete().eq("job_id", jobId).eq("user_id", userId);
  if (error) redirect(`/jobs/${jobId}?error=team`);
  revalidatePath(`/jobs/${jobId}`);
}

// Called after the browser has put the file into storage.
export async function recordFile(input: {
  id: string;
  jobId: string;
  kind: FileKind;
  name: string;
  path: string;
  size: number;
  mimeType: string;
}): Promise<FormState> {
  const { supabase, profile } = await requireUser();
  const parsed = z
    .object({
      id: uuid,
      jobId: uuid,
      kind: z.enum(FILE_KINDS as [FileKind, ...FileKind[]]),
      name: z.string().trim().min(1).max(255),
      path: z.string().min(1).max(400),
      size: z.number().int().nonnegative(),
      mimeType: z.string().max(200),
    })
    .safeParse(input);
  if (!parsed.success) return { error: "That upload didn't look right. Try again." };
  const f = parsed.data;
  if (!f.path.startsWith(`${f.jobId}/${f.id}-`)) return { error: "That upload didn't look right. Try again." };

  const { error } = await supabase.from("job_files").insert({
    id: f.id,
    job_id: f.jobId,
    kind: f.kind,
    name: f.name,
    storage_path: f.path,
    size_bytes: f.size,
    mime_type: f.mimeType || null,
    uploaded_by: profile.id,
  });
  if (error) {
    // Don't leave a stray file behind.
    await supabase.storage.from("job-files").remove([f.path]);
    return { error: dbError(error.message) };
  }

  revalidatePath(`/jobs/${f.jobId}`);
  return { ok: `Uploaded ${f.name}.` };
}

export async function deleteFile(form: FormData) {
  const { supabase } = await requireUser();
  const fileId = uuid.parse(form.get("file_id"));
  const jobId = uuid.parse(form.get("job_id"));

  const { data, error } = await supabase.from("job_files").delete().eq("id", fileId).select("storage_path");
  if (error || !data?.length) redirect(`/jobs/${jobId}?error=file`);
  await supabase.storage.from("job-files").remove(data.map((d) => d.storage_path));
  revalidatePath(`/jobs/${jobId}`);
}
