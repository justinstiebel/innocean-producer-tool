import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { personName } from "@/lib/domain";
import { buyoutStatus, todayIso } from "@/lib/buyouts";
import { formatWhen } from "@/lib/timings";
import { ACTIVE, daysBetween, flagsFor, sortForOverview, type Flag, type JobFacts } from "@/lib/overview";
import { healthOf, ruleChecks, visibleItems } from "@/lib/job-checks";
import { rulesFor, type JobRows } from "@/lib/job-rules";
import { readItems } from "@/lib/job-state";
import type { PortfolioJob } from "@/lib/portfolio";
import type {
  AgencyCostRow,
  BidLineRow,
  BidRow,
  BriefRow,
  BuyoutProposalRow,
  BuyoutRow,
  JobAiStatusRow,
  JobMemberRow,
  JobRow,
  JobStateRow,
  ProfileRow,
  TimingRow,
  TreatmentRow,
} from "@/lib/database.types";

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

// ---------------------------------------------------------------------------
// The Head of Production's portfolio: the same fixed checks as each job page,
// run over every job in one go, plus the assistant's last read per job.
// ---------------------------------------------------------------------------

export type PortfolioData = { jobs: PortfolioJob[]; people: { id: string; name: string }[]; readAt: string | null };

export async function loadPortfolio(supabase: Client, userId: string): Promise<PortfolioData> {
  const [jobs, members, profiles, briefs, bids, lines, costs, treatments, timings, buyouts, proposals, audit, states, dismissed, aiLines] = await Promise.all([
    supabase.from("jobs").select("*").in("status", ACTIVE).order("updated_at", { ascending: false }).limit(300),
    supabase.from("job_members").select("*"),
    supabase.from("profiles").select("*"),
    supabase.from("briefs").select("id, job_id, kind, version, file_id, created_at").order("version", { ascending: false }),
    supabase.from("bids").select("*"),
    supabase.from("bid_lines").select("*"),
    supabase.from("agency_costs").select("*"),
    supabase.from("treatments").select("id, job_id, vendor, summary"),
    supabase.from("timings").select("*").order("starts_at").limit(5000),
    supabase.from("buyouts").select("*"),
    supabase.from("buyout_proposals").select("*").eq("status", "proposed"),
    supabase.from("audit_log").select("job_id, created_at").not("job_id", "is", null).order("created_at", { ascending: false }).limit(5000),
    supabase.from("job_state").select("*"),
    supabase.from("ai_dismissals").select("job_id, fingerprint").eq("user_id", userId),
    supabase.from("job_ai_status").select("*"),
  ]);

  const group = <T extends { job_id: string }>(rows: unknown[] | null) => {
    const m = new Map<string, T[]>();
    for (const r of (rows ?? []) as T[]) {
      const list = m.get(r.job_id);
      if (list) list.push(r);
      else m.set(r.job_id, [r]);
    }
    return (id: string) => m.get(id) ?? [];
  };
  const memberOf = group<JobMemberRow>(members.data);
  const briefOf = group<BriefRow>(briefs.data);
  const bidOf = group<BidRow>(bids.data);
  const lineOf = group<BidLineRow>(lines.data);
  const costOf = group<AgencyCostRow>(costs.data);
  const treatmentOf = group<TreatmentRow>(treatments.data);
  const timingOf = group<TimingRow>(timings.data);
  const buyoutOf = group<BuyoutRow>(buyouts.data);
  const proposalOf = group<BuyoutProposalRow>(proposals.data);
  const lastActivity = new Map<string, string>();
  for (const a of (audit.data ?? []) as { job_id: string; created_at: string }[]) {
    if (!lastActivity.has(a.job_id)) lastActivity.set(a.job_id, a.created_at);
  }
  const stateOf = new Map(((states.data ?? []) as JobStateRow[]).map((s) => [s.job_id, s]));
  const aiLineOf = new Map(((aiLines.data ?? []) as JobAiStatusRow[]).map((s) => [s.job_id, s]));
  const gone = new Map<string, Set<string>>();
  for (const d of (dismissed.data ?? []) as { job_id: string; fingerprint: string }[]) {
    if (!gone.has(d.job_id)) gone.set(d.job_id, new Set());
    gone.get(d.job_id)!.add(d.fingerprint);
  }
  const people = new Map(((profiles.data ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));
  const today = todayIso();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const out: PortfolioJob[] = ((jobs.data ?? []) as JobRow[]).map((job) => {
    const rows: JobRows = {
      job,
      members: memberOf(job.id),
      briefs: briefOf(job.id),
      bids: bidOf(job.id),
      lines: lineOf(job.id),
      costs: costOf(job.id),
      treatments: treatmentOf(job.id),
      timings: timingOf(job.id),
      buyouts: buyoutOf(job.id),
      proposals: proposalOf(job.id),
      lastActivityAt: lastActivity.get(job.id) ?? job.updated_at,
    };
    const rules = ruleChecks(rulesFor(rows, today, true, now));
    const state = stateOf.get(job.id);
    const ai = readItems(state?.items).filter((i) => i.source === "ai");
    const items = visibleItems([...rules, ...ai], "all", gone.get(job.id) ?? new Set());
    const producers = rows.members.filter((m) => m.role === "producer").map((m) => ({ id: m.user_id, name: people.get(m.user_id) ?? "Someone" }));
    return {
      id: job.id,
      number: job.job_number,
      title: job.title,
      client: [job.client, job.brand].filter(Boolean).join(" · ") || null,
      status: job.status,
      producers,
      health: healthOf(rules),
      // The job's own read first; else the one-line status from the board.
      summary: state?.summary ?? aiLineOf.get(job.id)?.summary ?? null,
      items,
      dates: rows.timings
        .filter((t) => (t.ends_at ?? t.starts_at) >= nowIso)
        .map((t) => ({ kind: t.kind, title: t.title, starts_at: t.starts_at, ends_at: t.ends_at, all_day: t.all_day })),
      daysQuiet: Math.floor((now - Date.parse(rows.lastActivityAt)) / 86_400_000),
    };
  });

  // Everyone who produces on any job, so people with nothing on show as free.
  const producerIds = new Set(((members.data ?? []) as JobMemberRow[]).filter((m) => m.role === "producer").map((m) => m.user_id));
  const team = [...producerIds].map((id) => ({ id, name: people.get(id) ?? "Someone" }));
  const readAt =
    [...((states.data ?? []) as JobStateRow[]), ...((aiLines.data ?? []) as JobAiStatusRow[])].map((s) => s.generated_at).sort().at(-1) ?? null;
  return { jobs: out, people: team, readAt };
}
