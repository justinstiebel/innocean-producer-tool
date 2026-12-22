import Link from "next/link";
import { notFound } from "next/navigation";
import { RefreshSummaries } from "@/components/RefreshSummaries";
import { RAG } from "@/components/JobAssistant";
import { requireUser } from "@/lib/session";
import { aiEnabled } from "@/lib/ai";
import { todayIso } from "@/lib/buyouts";
import { STATUSES, STATUS_LABELS, formatDateTime, seesAllJobs } from "@/lib/domain";
import { AREA_PATHS } from "@/lib/job-checks";
import { loadPortfolio } from "@/lib/overview-data";
import { teamLoad, topItems, type PortfolioJob } from "@/lib/portfolio";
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
  const loads = teamLoad(data.jobs, today, data.people);
  const aiOn = aiEnabled();
  const stretched = loads.filter((l) => l.tone === "bad" || l.tone === "warn").length;
  const rank = { stuck: 0, attention: 1, on_track: 2 } as const;
  const ordered = [...data.jobs].sort((x, y) => rank[x.health] - rank[y.health] || (x.dates[0]?.starts_at ?? "9").localeCompare(y.dates[0]?.starts_at ?? "9"));
  const counts = { stuck: 0, attention: 0, on_track: 0 };
  for (const j of data.jobs) counts[j.health] += 1;

  return (
    <div className="stack-lg portfolio">
      <div className="page-head">
        <div className="spread">
          <h1>Production overview</h1>
          {aiOn && <RefreshSummaries hasAny={Boolean(data.readAt)} />}
        </div>
        
        <div className="meta">
          <span>{data.jobs.length} active {data.jobs.length === 1 ? "job" : "jobs"}</span>
          {data.readAt && <span className="dot-sep">Assistant’s last read {formatDateTime(data.readAt)}</span>}
        </div>
      </div>


      <nav className="rag-summary" aria-label="Jobs by status">
        {(["stuck", "attention", "on_track"] as const).map((h) => (
          <a key={h} href="#jobs" className={`rag rag-${RAG[h].tone}`}>
            <i aria-hidden="true" />
            <strong>{counts[h]}</strong>
            <span>{RAG[h].label}</span>
          </a>
        ))}
        <Link href="/overview/team" className="rag-team">
          <span className="pf-faces">{loads.slice(0, 6).map((l) => <i key={l.id} title={l.name} className={`tone-${l.tone}`}>{initialsOf(l.name)}</i>)}</span>
          <span>{stretched ? `${stretched} stretched` : "Team has room"}</span>
        </Link>
      </nav>

      <section id="jobs" aria-label="Jobs">
        {ordered.length === 0 ? (
          <p className="band-empty">No active jobs.</p>
        ) : (
          <ul className="rag-list">
            {ordered.map((j) => {
              const top = topItems(j.items, ["now", "soon"])[0];
              const next = j.dates[0];
              return (
                <li key={j.id} className={`rag-row health-${j.health}`}>
                  <span className={`rag rag-${RAG[j.health].tone}`} title={RAG[j.health].hint}><i aria-hidden="true" /></span>
                  <Link href={`/jobs/${j.id}`} className="rag-title">
                    <strong>{j.title}</strong>
                    <span className="notation faint">{j.number}</span>
                  </Link>
                  <MiniFlow status={j.status} />
                  <span className="pf-faces" aria-label={j.producers.map((p) => p.name).join(", ") || "No producer"}>
                    {j.producers.length ? j.producers.slice(0, 3).map((p) => <i key={p.id} title={p.name}>{initialsOf(p.name)}</i>) : <i className="empty" title="No producer">?</i>}
                  </span>
                  <span className="rag-note">
                    {top ? <Link href={`/jobs/${j.id}/${AREA_PATHS[top.area]}`}>{top.title}</Link> : next ? <>{next.title} <span className="faint">{formatWhen(next.starts_at, next.ends_at, next.all_day)}</span></> : <span className="faint">Nothing open</span>}
                  </span>
                </li>
              );
            })}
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

