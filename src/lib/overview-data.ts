import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { personName } from "@/lib/domain";
import { buyoutStatus, todayIso } from "@/lib/buyouts";
import { formatWhen } from "@/lib/timings";
import { daysBetween, flagsFor, sortForOverview, type Flag, type JobFacts } from "@/lib/overview";
import type { JobAiStatusRow, JobMemberRow, JobRow, ProfileRow, TimingRow } from "@/lib/database.types";

type Client = Awaited<ReturnType<typeof createClient>>;

export type OverviewRow = { facts: JobFacts; flags: Flag[]; ai: JobAiStatusRow | null };

// Everything the board needs, in a handful of queries, read with the
// person's own rights (heads and admins see every job).
export async function loadOverview(supabase: Client): Promise<{ rows: OverviewRow[]; people: Map<string, string> }> {
  const nowIso = new Date().toISOString();
  const [jobs, members, profiles, timings, bids, briefs, treatments, buyouts, audit, ai, proposals] = await Promise.all([
    supabase.from("jobs").select("*").order("updated_at", { ascending: false }).limit(500),
    supabase.from("job_members").select("*"),
    supabase.from("profiles").select("*"),
    supabase.from("timings").select("job_id, title, starts_at, ends_at, all_day").gte("starts_at", nowIso).order("starts_at").limit(2000),
    supabase.from("bids").select("job_id, vendor, status").eq("kind", "main"),
    supabase.from("briefs").select("job_id"),
    supabase.from("treatments").select("job_id"),
    supabase.from("buyouts").select("job_id, starts_on, ends_on"),
    supabase.from("audit_log").select("job_id, created_at").not("job_id", "is", null).order("created_at", { ascending: false }).limit(5000),
    supabase.from("job_ai_status").select("*"),
    supabase.from("buyout_proposals").select("job_id").eq("status", "proposed"),
  ]);

  const people = new Map(((profiles.data ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));
  const count = (rows: { job_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.job_id, (m.get(r.job_id) ?? 0) + 1);
    return m;
  };
  const briefCount = count(briefs.data as { job_id: string }[] | null);
  const treatmentCount = count(treatments.data as { job_id: string }[] | null);
  const toCheck = count(proposals.data as { job_id: string }[] | null);
  const bidRows = (bids.data ?? []) as { job_id: string; vendor: string; status: string }[];
  const lastActivity = new Map<string, string>();
  for (const a of (audit.data ?? []) as { job_id: string; created_at: string }[]) {
    if (!lastActivity.has(a.job_id)) lastActivity.set(a.job_id, a.created_at);
  }
  const nextDate = new Map<string, Pick<TimingRow, "title" | "starts_at" | "ends_at" | "all_day">>();
  for (const t of (timings.data ?? []) as (Pick<TimingRow, "title" | "starts_at" | "ends_at" | "all_day"> & { job_id: string })[]) {
    if (!nextDate.has(t.job_id)) nextDate.set(t.job_id, t);
  }
  const today = todayIso();
  const due = new Map<string, number>();
  for (const b of (buyouts.data ?? []) as { job_id: string; starts_on: string; ends_on: string | null }[]) {
    if (buyoutStatus(b, today) === "due") due.set(b.job_id, (due.get(b.job_id) ?? 0) + 1);
  }
  const aiByJob = new Map(((ai.data ?? []) as JobAiStatusRow[]).map((a) => [a.job_id, a]));
  const memberRows = (members.data ?? []) as JobMemberRow[];
  const now = new Date();

  const rows = ((jobs.data ?? []) as JobRow[]).map((j) => {
    const last = lastActivity.get(j.id) ?? j.updated_at;
    const next = nextDate.get(j.id);
    const facts: JobFacts = {
      id: j.id,
      number: j.job_number,
      title: j.title,
      client: [j.client, j.brand].filter(Boolean).join(" · ") || null,
      status: j.status,
      producers: memberRows.filter((m) => m.job_id === j.id && m.role === "producer").map((m) => people.get(m.user_id) ?? "Someone"),
      lastActivityAt: last,
      daysQuiet: daysBetween(last, now),
      nextDate: next ? { title: next.title, when: formatWhen(next.starts_at, next.ends_at, next.all_day), startsAt: next.starts_at } : null,
      daysToNext: next ? Math.max(0, -daysBetween(next.starts_at, now)) : null,
      bids: bidRows.filter((b) => b.job_id === j.id).length,
      awarded: bidRows.find((b) => b.job_id === j.id && b.status === "awarded")?.vendor ?? null,
      briefs: briefCount.get(j.id) ?? 0,
      treatments: treatmentCount.get(j.id) ?? 0,
      buyoutsDue: due.get(j.id) ?? 0,
      buyoutsToCheck: toCheck.get(j.id) ?? 0,
      createdAt: j.created_at,
    };
    return { facts, flags: flagsFor(facts), ai: aiByJob.get(j.id) ?? null };
  });
  return { rows: sortForOverview(rows), people };
}
