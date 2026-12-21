"use server";

import { revalidatePath } from "next/cache";
import { dbError, signedInWriter, type FormState } from "@/lib/action-helpers";
import { aiEnabled, summarizeJobs } from "@/lib/ai";
import { seesAllJobs } from "@/lib/domain";
import { ACTIVE } from "@/lib/overview";
import { loadOverview } from "@/lib/overview-data";
import { todayIso } from "@/lib/buyouts";

const AI_LIMIT = { limit: 6, windowMs: 10 * 60_000 };

// Writes a fresh status line for every active job in one AI request.
export async function refreshJobSummaries(): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter(AI_LIMIT, "ai");
  if (!seesAllJobs(profile)) return { error: "Only the Head of Production and admins can do that." };
  if (limited) return { error: "That's a lot of summaries in a short time. Wait a few minutes." };
  if (!aiEnabled()) return { error: "AI summaries are switched off on this site." };

  const { rows } = await loadOverview(supabase);
  const active = rows.filter((r) => ACTIVE.includes(r.facts.status)).slice(0, 60);
  if (!active.length) return { ok: "No active jobs to summarise." };
  const result = await summarizeJobs(
    active.map((r) => ({ ...r.facts, flags: r.flags.map((f) => f.text) })),
    todayIso(),
  );
  if ("error" in result) return { error: result.error };

  const now = new Date().toISOString();
  const upserts = [...result.summaries.entries()].map(([job_id, summary]) => ({ job_id, summary, generated_at: now, generated_by: profile.id }));
  if (upserts.length) {
    const { error } = await supabase.from("job_ai_status").upsert(upserts, { onConflict: "job_id" });
    if (error) return { error: dbError(error.message, { action: "refreshJobSummaries", user: profile.id }) };
  }
  revalidatePath("/overview");
  return { ok: `Summaries written for ${upserts.length} ${upserts.length === 1 ? "job" : "jobs"}.` };
}
