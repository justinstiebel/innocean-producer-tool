import type { CheckItem, Severity } from "@/lib/job-checks";
import type { JobStatus, TimingKind } from "@/lib/database.types";

// The Head of Production's portfolio, as plain data. Health and what is
// urgent come from fixed rules; the assistant only adds the sentence.

export type PortfolioDate = { kind: TimingKind; title: string; starts_at: string; ends_at: string | null; all_day: boolean };

export type PortfolioJob = {
  id: string;
  number: string | null;
  title: string;
  client: string | null;
  status: JobStatus;
  producers: { id: string; name: string }[];
  health: "on_track" | "attention" | "stuck";
  summary: string | null;
  items: CheckItem[];
  dates: PortfolioDate[]; // upcoming, soonest first
  daysQuiet: number | null;
};

const DAY = 86_400_000;
const dayOf = (iso: string) => iso.slice(0, 10);
const daysFrom = (today: string, iso: string) => Math.round((Date.parse(dayOf(iso)) - Date.parse(today)) / DAY);
const rank: Record<Severity, number> = { now: 0, soon: 1, later: 2 };

export function topItems(items: CheckItem[], severity: Severity[], n = 3): CheckItem[] {
  return items
    .filter((i) => severity.includes(i.severity))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || (a.source === "rule" ? -1 : 1) - (b.source === "rule" ? -1 : 1))
    .slice(0, n);
}

export type Sorted = {
  now: PortfolioJob[];
  coming: { job: PortfolioJob; items: CheckItem[]; dates: PortfolioDate[] }[];
  well: PortfolioJob[];
};

// Needs you now: anything urgent. Coming down the road: no urgent point, but
// something within two to six weeks (an issue, or a shoot or delivery that
// is close enough to plan for). Running well: the rest.
export function sortPortfolio(jobs: PortfolioJob[], today: string): Sorted {
  const out: Sorted = { now: [], coming: [], well: [] };
  for (const j of jobs) {
    if (j.items.some((i) => i.severity === "now")) {
      out.now.push(j);
      continue;
    }
    const items = topItems(j.items, ["soon", "later"]);
    const dates = j.dates.filter((d) => (d.kind === "shoot" || d.kind === "delivery") && daysFrom(today, d.starts_at) <= 42);
    if (items.length) out.coming.push({ job: j, items, dates: dates.slice(0, 2) });
    else out.well.push(j);
  }
  const urgency = (j: PortfolioJob) => (j.health === "stuck" ? 0 : 1) * 100 - j.items.filter((i) => i.severity === "now").length;
  out.now.sort((a, b) => urgency(a) - urgency(b));
  out.coming.sort((a, b) => rank[a.items[0].severity] - rank[b.items[0].severity]);
  return out;
}

export type Clash = { a: { job: string; title: string }; b: { job: string; title: string }; day: string };
export type Load = {
  id: string;
  name: string;
  jobs: { id: string; title: string; status: JobStatus; health: PortfolioJob["health"] }[];
  shootDays: number; // in the next six weeks
  nextShoot: string | null;
  clashes: Clash[];
  tone: "good" | "ok" | "warn" | "bad";
  verdict: string;
};

function shootDays(d: PortfolioDate): string[] {
  const start = Date.parse(dayOf(d.starts_at));
  const end = Date.parse(dayOf(d.ends_at ?? d.starts_at));
  const out: string[] = [];
  for (let t = start; t <= end && out.length < 60; t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// Per producer: how many active jobs, shoot days coming, and shoots on two
// jobs on the same day. Every number comes with what it means.
export function teamLoad(jobs: PortfolioJob[], today: string, people: { id: string; name: string }[] = []): Load[] {
  const by = new Map<string, { name: string; jobs: PortfolioJob[] }>();
  for (const p of people) by.set(p.id, { name: p.name, jobs: [] });
  for (const j of jobs) {
    for (const p of j.producers) {
      if (!by.has(p.id)) by.set(p.id, { name: p.name, jobs: [] });
      by.get(p.id)!.jobs.push(j);
    }
  }
  const horizon = 42;
  const loads: Load[] = [];
  for (const [id, { name, jobs: mine }] of by) {
    const days = new Map<string, { job: string; title: string }[]>();
    let next: string | null = null;
    for (const j of mine) {
      for (const d of j.dates.filter((x) => x.kind === "shoot")) {
        for (const day of shootDays(d)) {
          const away = daysFrom(today, day);
          if (away < 0 || away > horizon) continue;
          if (!next || day < next) next = day;
          const list = days.get(day) ?? [];
          if (!list.some((x) => x.job === j.id)) list.push({ job: j.id, title: j.title });
          days.set(day, list);
        }
      }
    }
    const clashes: Clash[] = [];
    for (const [day, list] of [...days].sort()) if (list.length > 1) clashes.push({ a: list[0], b: list[1], day });
    const n = mine.length;
    const shoot = days.size;
    let tone: Load["tone"] = "ok";
    let verdict = `${n} ${n === 1 ? "job" : "jobs"}, workable`;
    if (clashes.length) {
      tone = "bad";
      verdict = `Two shoots on the same day (${clashes.length === 1 ? "1 day" : `${clashes.length} days`})`;
    } else if (n >= 4 || shoot >= 12) {
      tone = "bad";
      verdict = "Overloaded";
    } else if (n === 3 || shoot >= 8) {
      tone = "warn";
      verdict = "Full: no room for another job";
    } else if (n <= 1 && (!next || daysFrom(today, next) > 21)) {
      tone = "good";
      verdict = n === 0 ? "Free: can take a job" : "Has room for another job";
    }
    loads.push({
      id,
      name,
      jobs: mine.map((j) => ({ id: j.id, title: j.title, status: j.status, health: j.health })),
      shootDays: shoot,
      nextShoot: next,
      clashes,
      tone,
      verdict,
    });
  }
  const order = { bad: 0, warn: 1, ok: 2, good: 3 };
  return loads.sort((a, b) => order[a.tone] - order[b.tone] || b.jobs.length - a.jobs.length || a.name.localeCompare(b.name));
}

// One sentence for the top of the page, from the counts.
export function headline(s: Sorted, loads: Load[]): string {
  const parts: string[] = [];
  parts.push(s.now.length ? `${s.now.length} ${s.now.length === 1 ? "job needs" : "jobs need"} you now` : "Nothing needs you right now");
  if (s.coming.length) parts.push(`${s.coming.length} to watch in the next weeks`);
  const clash = loads.filter((l) => l.clashes.length).length;
  const over = loads.filter((l) => l.tone === "bad" && !l.clashes.length).length;
  if (clash) parts.push(`${clash} ${clash === 1 ? "producer has" : "producers have"} clashing shoots`);
  if (over) parts.push(`${over} overloaded`);
  parts.push(`${s.well.length} running well`);
  return `${parts.join(", ")}.`;
}

const SEV_TEXT: Record<Severity, string> = { now: "NOW", soon: "within 2 weeks", later: "later" };

// The portfolio as text for the overview chat.
export function portfolioDossier(jobs: PortfolioJob[], loads: Load[], today: string, stageLabel: (s: JobStatus) => string): string {
  const out: string[] = [`# Production department portfolio`, `Today: ${today}`, `Active jobs: ${jobs.length}`, ""];
  for (const j of jobs) {
    out.push(`## ${j.number ?? "(no number)"} ${j.title}${j.client ? ` (${j.client})` : ""}`);
    out.push(`Stage: ${stageLabel(j.status)}. Health: ${j.health}. Producers: ${j.producers.map((p) => p.name).join(", ") || "none"}. Last change ${j.daysQuiet ?? "?"} days ago.`);
    if (j.summary) out.push(`Last read: ${j.summary}`);
    for (const i of j.items.slice(0, 8)) out.push(`- [${SEV_TEXT[i.severity]}] ${i.title}: ${i.detail} Next step: ${i.action}`);
    const dates = j.dates.filter((d) => d.kind !== "other").slice(0, 6);
    if (dates.length) out.push(`Coming dates: ${dates.map((d) => `${d.title} (${d.kind}) ${d.starts_at.slice(0, 10)}${d.ends_at ? ` to ${d.ends_at.slice(0, 10)}` : ""}`).join("; ")}`);
    out.push("");
  }
  out.push("# Producers");
  for (const l of loads) {
    out.push(`- ${l.name}: ${l.jobs.length} active jobs (${l.jobs.map((j) => j.title).join(", ") || "none"}); ${l.shootDays} shoot days in the next 6 weeks; ${l.verdict}.${l.clashes.length ? ` Clashes: ${l.clashes.map((c) => `${c.day} ${c.a.title} + ${c.b.title}`).join("; ")}.` : ""}`);
  }
  return out.join("\n");
}
