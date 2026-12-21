import type { JobStatus } from "@/lib/database.types";

// What the all-jobs overview knows about one job, and the plain rules that
// flag it as possibly stuck. The AI summary reads the same facts.

export type JobFacts = {
  id: string;
  number: string | null;
  title: string;
  client: string | null;
  status: JobStatus;
  producers: string[];
  lastActivityAt: string | null;
  daysQuiet: number | null;
  nextDate: { title: string; when: string; startsAt: string } | null;
  daysToNext: number | null;
  bids: number;
  awarded: string | null;
  briefs: number;
  treatments: number;
  buyoutsDue: number;
  buyoutsToCheck?: number;
  createdAt: string;
};

export const ACTIVE: JobStatus[] = ["briefing", "bidding", "awarded", "in_production", "delivered"];

export const DAY = 86_400_000;

export function daysBetween(fromIso: string, to: Date): number {
  return Math.floor((to.getTime() - new Date(fromIso).getTime()) / DAY);
}

export type Flag = { tone: "warn" | "bad"; text: string };

export function flagsFor(f: JobFacts): Flag[] {
  if (!ACTIVE.includes(f.status)) return [];
  const flags: Flag[] = [];
  if (f.daysQuiet != null && f.daysQuiet >= 14) flags.push({ tone: "bad", text: `Nothing has happened for ${f.daysQuiet} days` });
  else if (f.daysQuiet != null && f.daysQuiet >= 7) flags.push({ tone: "warn", text: `Quiet for ${f.daysQuiet} days` });
  if (f.producers.length === 0) flags.push({ tone: "bad", text: "No producer on the job" });
  if (f.status === "briefing" && f.briefs === 0) flags.push({ tone: "warn", text: "No brief yet" });
  if (f.status === "bidding" && f.bids === 0) flags.push({ tone: "warn", text: "In triple bid, but no bids in yet" });
  if ((f.status === "awarded" || f.status === "in_production") && !f.awarded) flags.push({ tone: "warn", text: "No bid marked as awarded" });
  if ((f.status === "awarded" || f.status === "in_production") && !f.nextDate) flags.push({ tone: "warn", text: "No dates ahead in the timings" });
  if ((f.buyoutsToCheck ?? 0) > 0) flags.push({ tone: "warn", text: `${f.buyoutsToCheck} buyout ${f.buyoutsToCheck === 1 ? "line" : "lines"} from bids to check` });
  if (f.buyoutsDue > 0) flags.push({ tone: "bad", text: `${f.buyoutsDue} ${f.buyoutsDue === 1 ? "buyout runs" : "buyouts run"} out within 30 days` });
  return flags;
}

// Jobs that need a look first, then by how soon something happens.
export function sortForOverview<T extends { facts: JobFacts; flags: Flag[] }>(rows: T[]): T[] {
  const weight = (r: T) => r.flags.reduce((a, f) => a + (f.tone === "bad" ? 3 : 1), 0);
  return [...rows].sort(
    (a, b) =>
      Number(ACTIVE.includes(b.facts.status)) - Number(ACTIVE.includes(a.facts.status)) ||
      weight(b) - weight(a) ||
      (a.facts.daysToNext ?? 9999) - (b.facts.daysToNext ?? 9999),
  );
}

export const OVERVIEW_SYSTEM = `You write the one-paragraph status line for each job on an advertising agency production team's overview board, read by the Head of Production.
For each job: say where it stands, whether it looks stuck and why, and the single most useful next step. Two or three short sentences, plain English, no headings, no lists.
Only use the facts given. Do not invent people, dates, money or reasons. If the facts are thin, say what is missing.
Neutral and direct; never judge a person.`;

export function overviewPrompt(jobs: (JobFacts & { flags: string[] })[], today: string): string {
  return `Today is ${today}. Here are the jobs as JSON. Write one status line per job, keyed by its id.\n\n${JSON.stringify(jobs, null, 1)}`;
}
