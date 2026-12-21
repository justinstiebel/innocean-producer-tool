import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CalendarDays, Sparkles, Users } from "lucide-react";
import { Section } from "@/components/Section";
import { RefreshSummaries } from "@/components/RefreshSummaries";
import { requireUser } from "@/lib/session";
import { aiEnabled } from "@/lib/ai";
import { STATUSES, STATUS_LABELS, formatDateTime, seesAllJobs } from "@/lib/domain";
import { ACTIVE } from "@/lib/overview";
import { loadOverview } from "@/lib/overview-data";
import type { JobStatus } from "@/lib/database.types";

export const instant = false;

// The Head of Production's board: every job, where it stands, what looks
// stuck, and who is working on what.
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  const { supabase, profile } = await requireUser();
  if (!seesAllJobs(profile)) notFound();
  const { stage } = await searchParams;

  const { rows } = await loadOverview(supabase);
  const active = rows.filter((r) => ACTIVE.includes(r.facts.status));
  const needLook = active.filter((r) => r.flags.length > 0);
  const filter = STATUSES.includes(stage as JobStatus) ? (stage as JobStatus) : null;
  const shown = filter ? rows.filter((r) => r.facts.status === filter) : active;
  const lastAi = rows.map((r) => r.ai?.generated_at).filter(Boolean).sort().at(-1) ?? null;

  // Producer -> their active jobs.
  const byProducer = new Map<string, typeof active>();
  for (const r of active) {
    for (const name of r.facts.producers.length ? r.facts.producers : ["No producer yet"]) {
      if (!byProducer.has(name)) byProducer.set(name, []);
      byProducer.get(name)!.push(r);
    }
  }
  const producers = [...byProducer.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="spread">
          <h1>All jobs at a glance</h1>
          {aiEnabled() && <RefreshSummaries hasAny={Boolean(lastAi)} />}
        </div>
        <div className="meta">
          <span>{active.length} active {active.length === 1 ? "job" : "jobs"}</span>
          <span className="dot-sep">{needLook.length} need a look</span>
          {lastAi && <span className="dot-sep">AI summaries from {formatDateTime(lastAi)}</span>}
        </div>
      </div>

      <nav className="stage-strip" aria-label="Jobs by stage">
        <Link href="/overview" aria-current={!filter ? "page" : undefined}>
          <strong>{active.length}</strong>
          <span>All active</span>
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/overview?stage=${s}`} aria-current={filter === s ? "page" : undefined}>
            <strong>{rows.filter((r) => r.facts.status === s).length}</strong>
            <span>{STATUS_LABELS[s]}</span>
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <p className="muted">{filter ? `No jobs in ${STATUS_LABELS[filter].toLowerCase()}.` : "No active jobs."}</p>
      ) : (
        <ul className="board">
          {shown.map(({ facts: f, flags, ai }) => (
            <li key={f.id} className={`board-job${flags.some((x) => x.tone === "bad") ? " bad" : flags.length ? " warn" : ""}`}>
              <div className="spread">
                <Link href={`/jobs/${f.id}`} className="board-title">
                  <span className="faint small">{f.number}</span>
                  <strong>{f.title}</strong>
                  {f.client && <span className="muted small">{f.client}</span>}
                </Link>
                <span className={`tag stage-${f.status}`}>{STATUS_LABELS[f.status]}</span>
              </div>
              <div className="board-facts small muted">
                <span><Users size={12} aria-hidden="true" /> {f.producers.length ? f.producers.join(", ") : "No producer"}</span>
                <span>
                  <CalendarDays size={12} aria-hidden="true" /> {f.nextDate ? `${f.nextDate.title}, ${f.nextDate.when}` : "Nothing planned"}
                </span>
                <span>{f.bids} {f.bids === 1 ? "bid" : "bids"}{f.awarded ? `, ${f.awarded} awarded` : ""}</span>
                {f.daysQuiet != null && <span>Last change {f.daysQuiet === 0 ? "today" : `${f.daysQuiet} ${f.daysQuiet === 1 ? "day" : "days"} ago`}</span>}
              </div>
              {flags.length > 0 && (
                <ul className="board-flags">
                  {flags.map((x) => (
                    <li key={x.text} className={x.tone}>
                      <AlertTriangle size={12} aria-hidden="true" /> {x.text}
                    </li>
                  ))}
                </ul>
              )}
              {ai ? (
                <p className="board-ai small">
                  <Sparkles size={12} aria-hidden="true" className="faint" /> {ai.summary}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Section id="people" icon={Users} title="Who's working on what" description="Active jobs per producer.">
        <div className="section-body">
          {producers.length === 0 ? (
            <p className="muted" style={{ padding: 20, margin: 0 }}>No active jobs.</p>
          ) : (
            <ul className="producer-load">
              {producers.map(([name, jobs]) => (
                <li key={name}>
                  <div className="spread">
                    <strong>{name}</strong>
                    <span className="faint small">{jobs.length} {jobs.length === 1 ? "job" : "jobs"}</span>
                  </div>
                  <ul>
                    {jobs.map(({ facts: f, flags }) => (
                      <li key={f.id}>
                        <Link href={`/jobs/${f.id}`}>{f.number ? `${f.number} ` : ""}{f.title}</Link>
                        <span className="faint small"> · {STATUS_LABELS[f.status]}{f.nextDate ? ` · next: ${f.nextDate.when}` : ""}</span>
                        {flags.length > 0 && <span className={`small ${flags.some((x) => x.tone === "bad") ? "bad-text" : "warn-text"}`}> · {flags[0].text}</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>
    </div>
  );
}
