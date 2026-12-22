// What if a producer is away for part of this job? Who could take it, going
// by the real jobs and dates everyone already has. Changes nobody's team.

import { teamLoad, type Load, type PortfolioDate, type PortfolioJob } from "@/lib/portfolio";
import { daysCovered, shiftDay } from "@/lib/timings";
import { isHoliday, isWeekend } from "./timing";

export type TeamScenario = { away: string; from: string; to: string };
export type Freelancer = { id: string; name: string; buy: number; sell: number };

export type Cover = {
  id: string;
  name: string;
  jobsNow: number;
  // Days in the window where this job and one of theirs both have something on.
  clashes: { day: string; title: string; shoot: boolean }[];
  after: Pick<Load, "tone" | "verdict">;
};

export const daysOf = (d: PortfolioDate) => daysCovered(d.starts_at, d.ends_at, d.all_day);

const within = (d: string, s: TeamScenario) => d >= s.from && d <= s.to;

export function affected(job: PortfolioJob, s: TeamScenario): PortfolioDate[] {
  return job.dates.filter((d) => daysOf(d).some((x) => within(x, s)));
}

export function workingDays(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to && n < 400; d = shiftDay(d, 1)) if (!isWeekend(d) && !isHoliday(d)) n++;
  return n;
}

export function coverFor(jobs: PortfolioJob[], jobId: string, people: { id: string; name: string }[], s: TeamScenario, today: string): Cover[] {
  const job = jobs.find((j) => j.id === jobId);
  if (!job) return [];
  const mine = new Map<string, boolean>(); // day -> is a shoot day of this job
  for (const d of job.dates) for (const x of daysOf(d)) if (within(x, s)) mine.set(x, mine.get(x) || d.kind === "shoot");

  const everyone = new Map(people.map((p) => [p.id, p.name]));
  for (const j of jobs) for (const p of j.producers) everyone.set(p.id, p.name);

  const out: Cover[] = [];
  for (const [id, name] of everyone) {
    if (id === s.away || job.producers.some((p) => p.id === id)) continue;
    const theirs = jobs.filter((j) => j.producers.some((p) => p.id === id));
    const clashes = new Map<string, Cover["clashes"][number]>();
    for (const j of theirs) {
      for (const d of j.dates) {
        for (const x of daysOf(d)) {
          if (!mine.has(x)) continue;
          const shoot = d.kind === "shoot" || Boolean(mine.get(x));
          if (!clashes.has(x) || (shoot && !clashes.get(x)!.shoot)) clashes.set(x, { day: x, title: `${d.title}, ${j.title}`, shoot });
        }
      }
    }
    const swapped = jobs.map((j) => (j.id === jobId ? { ...j, producers: [...j.producers.filter((p) => p.id !== s.away), { id, name }] } : j));
    const after = teamLoad(swapped, today, [{ id, name }]).find((l) => l.id === id)!;
    out.push({ id, name, jobsNow: theirs.length, clashes: [...clashes.values()].sort((a, b) => a.day.localeCompare(b.day)), after: { tone: after.tone, verdict: after.verdict } });
  }
  const shoots = (c: Cover) => c.clashes.filter((x) => x.shoot).length;
  return out.sort((a, b) => shoots(a) - shoots(b) || a.clashes.length - b.clashes.length || a.jobsNow - b.jobsNow || a.name.localeCompare(b.name));
}
