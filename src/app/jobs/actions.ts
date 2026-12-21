"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import {
  FILE_KINDS,
  FILE_TYPES,
  MAX_FILE_BYTES,
  ROLES,
  contentMatchesExtension,
  emailSchema,
  fileExtension,
  firstError,
  readJobForm,
  storagePath,
} from "@/lib/domain";
import type { FileKind, JobRole } from "@/lib/database.types";
import { LIMITS, hit } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security-log";
import { supabaseEnv } from "@/lib/env";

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

const TOO_FAST = "You're doing that too often. Wait a minute and try again.";

// The signed-in person, with a per-person cap on how fast they can write.
async function signedInWriter(limit: { limit: number; windowMs: number } = LIMITS.writesPerUser, bucket = "write") {
  const session = await requireUser();
  if (!hit(`${bucket}:${session.profile.id}`, limit.limit, limit.windowMs)) {
    logSecurityEvent("request.rate_limited", { user: session.profile.id, bucket });
    return { ...session, limited: true as const };
  }
  return { ...session, limited: false as const };
}

// Plain-language errors. Database details stay in the server log.
function dbError(message: string, context: Record<string, unknown> = {}): string {
  if (/row-level security|permission denied/i.test(message)) {
    logSecurityEvent("access.denied", context);
    return "You don't have permission to do that on this job.";
  }
  if (/duplicate key.*job_number/i.test(message)) return "There’s already a job with that number. Open it from the job list.";
  if (/at least one producer/i.test(message)) return "A job needs at least one producer.";
  if (/violates check constraint/i.test(message)) return "One of the fields is too long or not valid.";
  console.error(JSON.stringify({ db_error: message, ...context }));
  return "Something went wrong. Try again, and tell the team if it keeps happening.";
}

export async function createJob(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const parsed = readJobForm(form);
  if (!parsed.success) return { error: firstError(parsed.error), values: typed(form) };

  const { data, error } = await supabase
    .from("jobs")
    .insert({ ...parsed.data, created_by: profile.id })
    .select("id")
    .single();
  if (error) return { error: dbError(error.message, { action: "createJob", user: profile.id }), values: typed(form) };

  revalidatePath("/jobs");
  redirect(`/jobs/${data.id}`);
}

export async function updateJob(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
  const id = uuid.safeParse(form.get("id"));
  if (!id.success) return { error: "Unknown job." };
  const parsed = readJobForm(form);
  if (!parsed.success) return { error: firstError(parsed.error), values: typed(form) };

  const { data, error } = await supabase.from("jobs").update(parsed.data).eq("id", id.data).select("id");
  if (error) return { error: dbError(error.message, { action: "updateJob", user: profile.id, job: id.data }), values: typed(form) };
  if (!data?.length) {
    logSecurityEvent("access.denied", { action: "updateJob", user: profile.id, job: id.data });
    return { error: "You don't have permission to edit this job." };
  }

  revalidatePath(`/jobs/${id.data}`);
  revalidatePath("/jobs");
  return { ok: "Saved." };
}

export async function deleteJob(form: FormData) {
  const { supabase, profile, limited } = await signedInWriter();
  const id = uuid.parse(form.get("id"));
  if (limited) redirect(`/jobs/${id}?error=delete`);

  const { data: files } = await supabase.from("job_files").select("storage_path").eq("job_id", id);
  const { data, error } = await supabase.from("jobs").delete().eq("id", id).select("id");
  if (error || !data?.length) {
    logSecurityEvent("access.denied", { action: "deleteJob", user: profile.id, job: id });
    redirect(`/jobs/${id}?error=delete`);
  }

  if (files?.length) {
    await supabase.storage.from("job-files").remove(files.map((f) => f.storage_path));
  }
  revalidatePath("/jobs");
  redirect("/jobs");
}

export async function addMember(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST };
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
    return { error: dbError(error.message, { action: "addMember", user: profile.id, job: jobId.data }) };
  }

  revalidatePath(`/jobs/${jobId.data}`);
  return { ok: `Added ${email.data}.` };
}

export async function changeMemberRole(form: FormData) {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.parse(form.get("job_id"));
  const userId = uuid.parse(form.get("user_id"));
  const role = z.enum(ROLES as [JobRole, ...JobRole[]]).parse(form.get("role"));
  if (limited) redirect(`/jobs/${jobId}?error=team`);

  const { data, error } = await supabase
    .from("job_members")
    .update({ role })
    .eq("job_id", jobId)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) {
    if (!data?.length) logSecurityEvent("access.denied", { action: "changeMemberRole", user: profile.id, job: jobId });
    redirect(`/jobs/${jobId}?error=team`);
  }
  revalidatePath(`/jobs/${jobId}`);
}

export async function removeMember(form: FormData) {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.parse(form.get("job_id"));
  const userId = uuid.parse(form.get("user_id"));
  if (limited) redirect(`/jobs/${jobId}?error=team`);

  const { data, error } = await supabase
    .from("job_members")
    .delete()
    .eq("job_id", jobId)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) {
    if (!data?.length) logSecurityEvent("access.denied", { action: "removeMember", user: profile.id, job: jobId });
    redirect(`/jobs/${jobId}?error=team`);
  }
  revalidatePath(`/jobs/${jobId}`);
}

const BAD_UPLOAD = "That upload didn't look right. Try again.";
const ALLOWED_TYPES = "PDF, Word, Excel, PowerPoint, text/CSV, images (PNG, JPG, WebP, HEIC), video (MP4, MOV), audio (MP3, WAV, M4A) or ZIP";

export type UploadTicket = { error?: string; id?: string; path?: string; token?: string; contentType?: string };

// Step 1: the server checks the person, the file kind, type and size, and
// hands back a one-time upload link for a fresh, random path.
export async function prepareUpload(input: {
  jobId: string;
  kind: FileKind;
  name: string;
  size: number;
}): Promise<UploadTicket> {
  const { supabase, profile, limited } = await signedInWriter(LIMITS.uploadsPerUser, "upload");
  if (limited) return { error: TOO_FAST };

  const parsed = z
    .object({
      jobId: uuid,
      kind: z.enum(FILE_KINDS as [FileKind, ...FileKind[]]),
      name: z.string().trim().min(1).max(255),
      size: z.number().int().positive(),
    })
    .safeParse(input);
  if (!parsed.success) return { error: BAD_UPLOAD };
  const f = parsed.data;

  const ext = fileExtension(f.name);
  const contentType = FILE_TYPES[ext];
  if (!contentType) {
    logSecurityEvent("upload.rejected", { reason: "type", ext, user: profile.id, job: f.jobId });
    return { error: `${f.name} can't be uploaded. Allowed: ${ALLOWED_TYPES}.` };
  }
  if (f.size > MAX_FILE_BYTES) {
    logSecurityEvent("upload.rejected", { reason: "size", size: f.size, user: profile.id, job: f.jobId });
    return { error: `${f.name} is over 100 MB.` };
  }

  const { data: allowed } = await supabase.rpc("can_upload_kind", { p_job_id: f.jobId, p_kind: f.kind });
  if (!allowed) {
    logSecurityEvent("access.denied", { action: "prepareUpload", user: profile.id, job: f.jobId, kind: f.kind });
    return { error: "You don't have permission to upload that kind of file to this job." };
  }

  const id = crypto.randomUUID();
  const path = storagePath(f.jobId, id, f.name);
  const { data, error } = await supabase.storage.from("job-files").createSignedUploadUrl(path);
  if (error || !data) return { error: dbError(error?.message ?? "no upload link", { action: "prepareUpload", user: profile.id }) };

  return { id, path, token: data.token, contentType };
}

// Step 2: after the browser has sent the file, check what actually
// arrived and record it on the job. Anything wrong is deleted again.
export async function recordFile(input: {
  id: string;
  jobId: string;
  kind: FileKind;
  name: string;
  path: string;
}): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter(LIMITS.uploadsPerUser, "upload");
  if (limited) return { error: TOO_FAST };
  const parsed = z
    .object({
      id: uuid,
      jobId: uuid,
      kind: z.enum(FILE_KINDS as [FileKind, ...FileKind[]]),
      name: z.string().trim().min(1).max(255),
      path: z.string().min(1).max(400),
    })
    .safeParse(input);
  if (!parsed.success) return { error: BAD_UPLOAD };
  const f = parsed.data;
  if (f.path !== storagePath(f.jobId, f.id, f.name)) return { error: BAD_UPLOAD };

  const reject = async (reason: string, message = BAD_UPLOAD) => {
    logSecurityEvent("upload.rejected", { reason, user: profile.id, job: f.jobId });
    await supabase.storage.from("job-files").remove([f.path]);
    return { error: message };
  };

  // Look at the first bytes of what was stored, not at the file name.
  const ext = fileExtension(f.name);
  const head = await readHead(supabase, f.path);
  if (!head) return reject("unreadable");
  if (!contentMatchesExtension(ext, head)) {
    return reject("content", `${f.name} doesn't look like a real .${ext} file, so it wasn't uploaded.`);
  }

  const { error } = await supabase.from("job_files").insert({
    id: f.id,
    job_id: f.jobId,
    kind: f.kind,
    name: f.name,
    storage_path: f.path,
    uploaded_by: profile.id,
  });
  if (error) {
    await supabase.storage.from("job-files").remove([f.path]);
    return { error: dbError(error.message, { action: "recordFile", user: profile.id, job: f.jobId }) };
  }

  revalidatePath(`/jobs/${f.jobId}`);
  return { ok: `Uploaded ${f.name}.` };
}

// The first 64 bytes of a stored file, read through a short-lived link
// on our own Supabase project (never a user-supplied address).
async function readHead(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  path: string,
): Promise<Uint8Array | null> {
  const { data } = await supabase.storage.from("job-files").createSignedUrl(path, 30);
  if (!data?.signedUrl) return null;
  const expected = new URL(supabaseEnv().url).origin;
  const url = new URL(data.signedUrl, expected);
  if (url.origin !== expected) return null;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-63" }, cache: "no-store", redirect: "error" });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer()).slice(0, 64);
  } catch {
    return null;
  }
}

export async function deleteFile(form: FormData) {
  const { supabase, profile, limited } = await signedInWriter();
  const fileId = uuid.parse(form.get("file_id"));
  const jobId = uuid.parse(form.get("job_id"));
  if (limited) redirect(`/jobs/${jobId}?error=file`);

  const { data, error } = await supabase.from("job_files").delete().eq("id", fileId).select("storage_path");
  if (error || !data?.length) {
    logSecurityEvent("access.denied", { action: "deleteFile", user: profile.id, job: jobId });
    redirect(`/jobs/${jobId}?error=file`);
  }
  await supabase.storage.from("job-files").remove(data.map((d) => d.storage_path));
  revalidatePath(`/jobs/${jobId}`);
}
