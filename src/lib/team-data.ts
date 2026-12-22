import "server-only";
import { todayIso } from "@/lib/buyouts";
import { STATUS_LABELS } from "@/lib/domain";
import { loadPortfolio } from "@/lib/overview-data";
import { teamLoad, type Load } from "@/lib/portfolio";
import type { FreelancerRow, PersonRow } from "@/lib/database.types";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type TeamData = { people: PersonRow[]; freelancers: FreelancerRow[]; loads: Load[] };

// The department's people: the directory, freelance producers and each
// producer's load. For the Head of Production and admins.
export async function loadTeam(supabase: Client, userId: string): Promise<TeamData> {
  const [{ data: p }, { data: f }, portfolio] = await Promise.all([
    supabase.from("people").select("*").order("full_name", { nullsFirst: false }).limit(2000),
    supabase.from("freelancers").select("*").order("name"),
    loadPortfolio(supabase, userId),
  ]);
  return {
    people: (p ?? []) as PersonRow[],
    freelancers: (f ?? []) as FreelancerRow[],
    loads: teamLoad(portfolio.jobs, todayIso(), portfolio.people),
  };
}

export function teamDossier(t: TeamData): string {
  const people = t.people.map((p) => `- ${p.full_name ?? p.email} <${p.email}>${p.title ? `, ${p.title}` : ""}${p.company ? `, ${p.company}` : ""}${p.user_id ? ", signed in" : ", not signed in yet"}`);
  const free = t.freelancers.map((f) => `- ${f.name}${f.email ? ` <${f.email}>` : ""}: buy ${f.buy_rate} / sell ${f.sell_rate} ${f.currency} a day${f.active ? "" : " (inactive)"}`);
  const loads = t.loads.map((l) => `- ${l.name}: ${l.verdict}; ${l.jobs.length} jobs (${l.jobs.map((j) => `${j.title}, ${STATUS_LABELS[j.status]}`).join("; ") || "none"}); ${l.shootDays} shoot days in the next six weeks${l.clashes.length ? `; ${l.clashes.length} shoot clashes` : ""}`);
  return [`## People list (${t.people.length})\n${people.join("\n") || "Nobody yet."}`, `## Freelance producers (${t.freelancers.length})\n${free.join("\n") || "None yet."}`, `## Producer load\n${loads.join("\n") || "No producers on any job yet."}`].join("\n\n");
}
