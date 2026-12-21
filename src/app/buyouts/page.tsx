import Link from "next/link";
import { AlertTriangle, BadgeCheck, Clock, History } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Section } from "@/components/Section";
import { BuyoutSummary } from "@/components/BuyoutList";
import { requireUser } from "@/lib/session";
import { BUYOUT_KINDS, BUYOUT_KIND_LABELS, buyoutStatus, sortByUrgency, todayIso, type BuyoutStatus } from "@/lib/buyouts";
import type { BuyoutKind, BuyoutRow, JobRow } from "@/lib/database.types";

export const instant = false;

type Group = { id: string; title: string; description: string; icon: typeof Clock; statuses: BuyoutStatus[] };

const GROUPS: Group[] = [
  { id: "due", title: "Ending within 30 days", description: "Extend, or make sure the material comes down by the end date.", icon: AlertTriangle, statuses: ["due"] },
  { id: "soon", title: "Ending within 90 days", description: "Time to ask the client whether they want to extend.", icon: Clock, statuses: ["soon"] },
  { id: "active", title: "Running", description: "Including rights that haven't started yet or have no end date.", icon: BadgeCheck, statuses: ["active", "upcoming", "perpetual"] },
  { id: "expired", title: "Expired", description: "The material shouldn't be used any more unless the rights were extended.", icon: History, statuses: ["expired"] },
];

export default async function BuyoutsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const filter = BUYOUT_KINDS.includes(kind as BuyoutKind) ? (kind as BuyoutKind) : null;
  const { supabase, profile } = await requireUser();

  // The database only returns buyouts on jobs where this person sees costs.
  let query = supabase.from("buyouts").select("*");
  if (filter) query = query.eq("kind", filter);
  const { data: bData, error } = await query;
  const today = todayIso();
  const buyouts = sortByUrgency((bData ?? []) as BuyoutRow[], today);

  const jobIds = [...new Set(buyouts.map((b) => b.job_id))];
  const { data: jData } = jobIds.length
    ? await supabase.from("jobs").select("id, title, job_number").in("id", jobIds)
    : { data: [] };
  const jobs = new Map(((jData ?? []) as Pick<JobRow, "id" | "title" | "job_number">[]).map((j) => [j.id, j]));

  return (
    <AppShell profile={profile} crumbs={[{ label: "Buyouts" }]}>
      <div className="stack-lg">
        <div className="page-head">
          <h1>Buyouts</h1>
          <p className="muted">Usage rights across all your jobs, with what runs out first at the top.</p>
        </div>

        <nav className="row filter-row" aria-label="Filter by type">
          <Link href="/buyouts" className={`tag${filter ? "" : " on"}`} aria-current={filter ? undefined : "page"}>All</Link>
          {BUYOUT_KINDS.map((k) => (
            <Link key={k} href={`/buyouts?kind=${k}`} className={`tag${filter === k ? " on" : ""}`} aria-current={filter === k ? "page" : undefined}>
              {BUYOUT_KIND_LABELS[k]}
            </Link>
          ))}
        </nav>

        {error && <p className="notice error">Couldn’t load buyouts. Try again.</p>}

        {buyouts.length === 0 ? (
          <p className="muted">
            {filter ? "No buyouts of this type." : "No buyouts yet. Add them on a job’s Buyouts page."} Producers and account people see the buyouts of their jobs here.
          </p>
        ) : (
          GROUPS.map((g) => {
            const items = buyouts.filter((b) => g.statuses.includes(buyoutStatus(b, today)));
            if (!items.length) return null;
            return (
              <Section key={g.id} id={g.id} icon={g.icon} title={`${g.title} (${items.length})`} description={g.description}>
                <div className="section-body">
                  <ul className="timing-list">
                    {items.map((b) => {
                      const job = jobs.get(b.job_id);
                      return (
                        <li key={b.id} className={`timing${g.id === "expired" ? " past" : ""}`}>
                          <BuyoutSummary b={b} today={today} job={job ?? { id: b.job_id, title: "Job", job_number: null }} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </Section>
            );
          })
        )}
      </div>
    </AppShell>
  );
}
