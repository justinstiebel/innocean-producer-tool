import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, Users } from "lucide-react";
import { AskPortfolio } from "@/components/AskJob";
import { RefreshSummaries } from "@/components/RefreshSummaries";
import { requireUser } from "@/lib/session";
import { aiEnabled } from "@/lib/ai";
import { todayIso } from "@/lib/buyouts";
import { STATUSES, STATUS_LABELS, formatDateTime, seesAllJobs } from "@/lib/domain";
import { AREA_PATHS, HEALTH_LABELS, type CheckItem } from "@/lib/job-checks";
import { loadPortfolio } from "@/lib/overview-data";
import { headline, sortPortfolio, teamLoad, topItems, type PortfolioJob } from "@/lib/portfolio";
import { formatWhen } from "@/lib/timings";

export const instant = false;

// The Head of Production's page: what needs you now, what is coming in the
// next weeks, what is running well, and how the team is loaded. Health and
// urgency come from fixed checks; the assistant writes the sentence.
export default async function OverviewPage() {
  const { supabase, profile } = await requireUser();
  if (!seesAllJobs(profile)) notFound();

  const today = todayIso();
  const data = await loadPortfolio(supabase, profile.id);
  const sorted = sortPortfolio(data.jobs, today);
  const loads = teamLoad(data.jobs, today, data.people);
  const aiOn = aiEnabled();
  const stretched = loads.filter((l) => l.tone === "bad" || l.tone === "warn").length;

  return (
    <div className="stack-lg portfolio">
      <div className="page-head">
        <div className="spread">
          <h1>Production overview</h1>
          {aiOn && <RefreshSummaries hasAny={Boolean(data.readAt)} />}
        </div>
        <p className="portfolio-headline">{headline(sorted, loads)}</p>
        <div className="meta">
          <span>{data.jobs.length} active {data.jobs.length === 1 ? "job" : "jobs"}</span>
          {data.readAt && <span className="dot-sep">Assistant’s last read {formatDateTime(data.readAt)}</span>}
        </div>
      </div>

      <nav className="portfolio-counts" aria-label="Summary">
        <a href="#now" className={sorted.now.length ? "tone-bad" : "tone-good"}>
          <strong>{sorted.now.length}</strong>
          <span>Need you now</span>
        </a>
        <a href="#coming" className={sorted.coming.length ? "tone-warn" : "tone-good"}>
          <strong>{sorted.coming.length}</strong>
          <span>Coming up</span>
        </a>
        <a href="#well" className="tone-good">
          <strong>{sorted.well.length}</strong>
          <span>Running well</span>
        </a>
        <a href="#team" className={loads.some((l) => l.tone === "bad") ? "tone-bad" : stretched ? "tone-warn" : "tone-good"}>
          <strong>{stretched}</strong>
          <span>{stretched === 1 ? "Producer stretched" : "Producers stretched"}</span>
        </a>
      </nav>

      {aiOn && <AskPortfolio />}

      <section id="now" aria-labelledby="now-h" className="portfolio-band">
        <h2 id="now-h" className="band-title tone-bad">Needs you now</h2>
        {sorted.now.length === 0 ? (
          <p className="band-empty">Nothing urgent on any job.</p>
        ) : (
          <ul className="pf-list">
            {sorted.now.map((j) => (
              <JobCard key={j.id} job={j} items={topItems(j.items, ["now"])} />
            ))}
          </ul>
        )}
      </section>

      <section id="coming" aria-labelledby="coming-h" className="portfolio-band">
        <h2 id="coming-h" className="band-title tone-warn">Coming down the road</h2>
        <p className="band-sub notation">2 to 6 weeks out</p>
        {sorted.coming.length === 0 ? (
          <p className="band-empty">Nothing on the horizon.</p>
        ) : (
          <ul className="pf-list">
            {sorted.coming.map(({ job, items, dates }) => (
              <JobCard key={job.id} job={job} items={items} dates={dates} />
            ))}
          </ul>
        )}
      </section>

      <section id="well" aria-labelledby="well-h" className="portfolio-band">
        <details>
          <summary>
            <h2 id="well-h" className="band-title tone-good">Running well</h2>
            <span className="faint small">{sorted.well.length} {sorted.well.length === 1 ? "job" : "jobs"}</span>
          </summary>
          {sorted.well.length === 0 ? (
            <p className="band-empty">None yet.</p>
          ) : (
            <ul className="pf-quiet">
              {sorted.well.map((j) => {
                const next = j.dates[0];
                return (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}`}>
                      <span className="faint small">{j.number}</span> {j.title}
                    </Link>
                    <span className="faint small">
                      {STATUS_LABELS[j.status]} · {j.producers.map((p) => p.name).join(", ") || "No producer"}
                      {next ? ` · next: ${next.title}, ${formatWhen(next.starts_at, next.ends_at, next.all_day)}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </details>
      </section>

      <section id="team" aria-labelledby="team-h" className="portfolio-band">
        <h2 id="team-h" className="band-title">
          <Users size={14} aria-hidden="true" /> Team
        </h2>
        <p className="band-sub notation">Next six weeks</p>
        {loads.length === 0 ? (
          <p className="band-empty">No producers on any job yet.</p>
        ) : (
          <ul className="team-grid">
            {loads.map((l) => (
              <li key={l.id} className={`team-card tone-${l.tone}`}>
                <div className="team-top">
                  <strong>{l.name}</strong>
                  <span className={`load-pill tone-${l.tone}`}>{l.verdict}</span>
                </div>
                <div className="team-viz">
                  <span className="team-jobs-dots" aria-label={`${l.jobs.length} ${l.jobs.length === 1 ? "job" : "jobs"}`}>
                    {l.jobs.map((j) => <i key={j.id} className={`health-${j.health}`} />)}
                    <em className="notation">{l.jobs.length} {l.jobs.length === 1 ? "job" : "jobs"}</em>
                  </span>
                  <span className="team-shoot" aria-label={`${l.shootDays} shoot days`}>
                    <span className="gl-meter"><i style={{ width: `${Math.min(100, (l.shootDays / 20) * 100)}%` }} /></span>
                    <em className="notation">{l.shootDays} shoot {l.shootDays === 1 ? "day" : "days"}</em>
                  </span>
                </div>
                {l.clashes.length > 0 && (
                  <ul className="team-clashes">
                    {l.clashes.slice(0, 3).map((c) => (
                      <li key={c.day}>
                        {formatWhen(`${c.day}T12:00:00Z`, null, true)}: {c.a.title} and {c.b.title}
                      </li>
                    ))}
                  </ul>
                )}
                {l.jobs.length > 0 && (
                  <ul className="team-jobs">
                    {l.jobs.map((j) => (
                      <li key={j.id}>
                        <span className={`dot health-${j.health}`} title={HEALTH_LABELS[j.health]} aria-hidden="true" />
                        <Link href={`/jobs/${j.id}`}>{j.title}</Link>
                        <span className="faint small"> {STATUS_LABELS[j.status]}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

    </div>
  );
}

function MiniFlow({ status }: { status: PortfolioJob["status"] }) {
  const at = STATUSES.indexOf(status);
  return (
    <span className="mini-flow" aria-label={`Stage: ${STATUS_LABELS[status]}`}>
      {STATUSES.map((s, i) => (
        <i key={s} className={i < at ? "done" : i === at ? "now" : undefined} />
      ))}
      <em className="notation">{STATUS_LABELS[status]}</em>
    </span>
  );
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

function JobCard({ job: j, items, dates = [] }: { job: PortfolioJob; items: CheckItem[]; dates?: PortfolioJob["dates"] }) {
  const top = items[0];
  const next = dates[0] ?? j.dates[0];
  return (
    <li className={`pf-card health-${j.health}`}>
      <div className="pf-head">
        <Link href={`/jobs/${j.id}`} className="pf-title">
          <span className="notation">{j.number}</span>
          <strong>{j.title}</strong>
        </Link>
        <span className="pf-faces" aria-label={j.producers.map((p) => p.name).join(", ") || "No producer"}>
          {j.producers.length ? j.producers.slice(0, 3).map((p) => <i key={p.id} title={p.name}>{initialsOf(p.name)}</i>) : <i className="empty" title="No producer">?</i>}
        </span>
      </div>
      <MiniFlow status={j.status} />
      {j.summary && <p className="pf-summary">{j.summary}</p>}
      {top && (
        <Link href={`/jobs/${j.id}/${AREA_PATHS[top.area]}`} className="pf-top">
          <span className={`pf-sev ${top.severity}`} aria-hidden="true" />
          <span>{top.title}</span>
          {items.length > 1 && <span className="notation faint">+{items.length - 1}</span>}
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
      {next && (
        <p className="pf-next">
          <CalendarDays size={12} aria-hidden="true" /> {next.title} <span className="faint">{formatWhen(next.starts_at, next.ends_at, next.all_day)}</span>
        </p>
      )}
    </li>
  );
}
