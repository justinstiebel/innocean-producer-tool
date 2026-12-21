import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { MODEL, aiEnabled, checkJob } from "@/lib/ai";
import { costOf, type Usage } from "@/lib/assistant";
import { HEALTH_LABELS, healthOf, mergeChecks, ruleChecks, type CheckItem } from "@/lib/job-checks";
import { loadJobContext } from "@/lib/job-context";
import type { JobStateRow } from "@/lib/database.types";

type Client = Awaited<ReturnType<typeof createClient>>;

export async function logAiCall(supabase: Client, userId: string, jobId: string | null, task: string, usage: Usage | null | undefined) {
  if (!usage) return;
  const { error } = await supabase.from("ai_calls").insert({
    user_id: userId,
    job_id: jobId,
    task,
    model: MODEL,
    input_tokens: usage.input_tokens ?? 0,
    output_tokens: usage.output_tokens ?? 0,
    cache_read_tokens: usage.cache_read_input_tokens ?? 0,
    cost_usd: costOf(usage),
  });
  if (error) console.error(JSON.stringify({ db_error: error.message, action: "logAiCall" }));
}

export function readItems(value: unknown): CheckItem[] {
  return Array.isArray(value) ? (value as CheckItem[]).filter((i) => i && typeof i.title === "string" && typeof i.key === "string") : [];
}

// Rebuilds a job's state: the fixed checks, plus the assistant's read when AI
// is on. Runs with the person's own rights; only people who can edit the job
// can save it.
export async function refreshJobState(supabase: Client, userId: string, jobId: string): Promise<{ ok: true; state: JobStateRow } | { error: string }> {
  const ctx = await loadJobContext(supabase, jobId, true);
  if (!ctx) return { error: "Unknown job." };
  const rules = ruleChecks(ctx.rules);
  let summary: string | null = null;
  let items: CheckItem[] = rules;
  if (aiEnabled()) {
    const result = await checkJob(ctx.dossier, rules);
    if ("error" in result) return { error: result.error };
    await logAiCall(supabase, userId, jobId, "job_check", result.usage);
    const merged = mergeChecks(rules, result.check);
    summary = merged.summary;
    items = merged.items;
  }
  const health = healthOf(rules); // health comes from fixed checks only
  const row = {
    job_id: jobId,
    health,
    summary: summary ?? `${HEALTH_LABELS[health]}. ${rules.length ? `${rules.length} ${rules.length === 1 ? "thing" : "things"} to look at.` : "Nothing stands out."}`,
    items,
    generated_at: new Date().toISOString(),
    generated_by: userId,
  };
  // Update first, insert if there was nothing yet: an upsert would also try to
  // rewrite job_id, which nobody may change.
  const { job_id: _id, ...changes } = row;
  void _id;
  const updated = await supabase.from("job_state").update(changes).eq("job_id", jobId).select("*").maybeSingle();
  const { data, error } = updated.error || updated.data ? updated : await supabase.from("job_state").insert(row).select("*").single();
  if (error) {
    console.error(JSON.stringify({ db_error: error.message, action: "refreshJobState", job: jobId }));
    return { error: "The read couldn't be saved." };
  }
  return { ok: true, state: data as JobStateRow };
}

export const STALE_MS = 12 * 60 * 60 * 1000;

/** True when the stored read is missing or older than STALE_MS. */
export function isStale(generatedAt: string | null | undefined): boolean {
  return !generatedAt || Date.now() - Date.parse(generatedAt) > STALE_MS;
}
