"use server";

import { revalidatePath } from "next/cache";
import { signedInWriter, uuid, type FormState } from "@/lib/action-helpers";
import { refreshJobState } from "@/lib/job-state";

const AI_LIMIT = { limit: 20, windowMs: 10 * 60_000 };

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export async function refreshJobCheck(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter(AI_LIMIT, "ai");
  if (limited) return { error: "That's a lot of checks in a short time. Wait a few minutes." };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const { data: canEdit } = await supabase.rpc("can_edit_job", { p_job_id: jobId.data });
  if (!canEdit) return { error: "Only producers on this job can run the check." };
  const result = await refreshJobState(supabase, profile.id, jobId.data);
  revalidatePath(`/jobs/${jobId.data}`);
  revalidatePath("/overview");
  revalidatePath("/jobs");
  return "error" in result ? { error: result.error } : { ok: "Checked just now." };
}

// "Not now": quiet until the issue itself changes.
export async function dismissCheck(form: FormData): Promise<void> {
  const { supabase, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const fp = str(form, "fingerprint");
  if (limited || !jobId.success || !fp || fp.length > 64) return;
  await supabase.from("ai_dismissals").upsert({ job_id: jobId.data, fingerprint: fp }, { ignoreDuplicates: true });
  revalidatePath(`/jobs/${jobId.data}`);
  revalidatePath("/jobs");
}

export async function setAiLevel(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const level = str(form, "ai_level");
  if (limited || !["all", "important", "quiet"].includes(level)) return;
  await supabase.from("profiles").update({ ai_level: level as "all" | "important" | "quiet" }).eq("id", profile.id);
  revalidatePath("/", "layout");
}
