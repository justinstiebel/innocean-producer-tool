import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { STATUS_LABELS, seesAllJobs } from "@/lib/domain";
import { HEALTH_LABELS } from "@/lib/job-checks";
import { loadTeam } from "@/lib/team-data";

export const instant = false;

function initials(name: string) {
  return name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

// Management › Team: the department's people. The studio is the way in:
// tell it who joins, and confirm the card.
export default async function TeamPage() {
  const { supabase, profile } = await requireUser();
  if (!seesAllJobs(profile)) notFound();
  const team = await loadTeam(supabase, profile.id);
  const free = team.loads.filter((l) => l.tone === "good").length;

  return (
    <div className="stack-lg portfolio team-page">
      <div className="page-head">
        <h1>Team</h1>
        <div className="glance" aria-label="Team at a glance">
          <span className="gl"><strong>{team.loads.length}</strong><em className="notation">producers</em></span>
          <span className="gl"><strong>{free}</strong><em className="notation">with room</em></span>
          <span className="gl"><strong>{team.freelancers.filter((f) => f.active).length}</strong><em className="notation">freelancers</em></span>
          <span className="gl"><strong>{team.people.length}</strong><em className="notation">people</em></span>
        </div>
      </div>


      <section aria-labelledby="load-h" className="portfolio-band">
        <h2 id="load-h" className="band-title">Producers</h2>
        <p className="band-sub notation">Next six weeks</p>
        {team.loads.length === 0 ? (
          <p className="band-empty">No producers on any job yet.</p>
        ) : (
          <ul className="face-grid">
            {team.loads.map((l) => (
              <li key={l.id} className={`face-card tone-${l.tone}`}>
                <span className="avatar big" aria-hidden="true">{initials(l.name)}</span>
                <strong>{l.name}</strong>
                <span className={`load-pill tone-${l.tone}`}>{l.verdict}</span>
                <span className="team-jobs-dots" aria-label={`${l.jobs.length} jobs`}>
                  {l.jobs.map((j) => (
                    <Link key={j.id} href={`/jobs/${j.id}`} title={`${j.title}, ${STATUS_LABELS[j.status]}, ${HEALTH_LABELS[j.health]}`}>
                      <i className={`health-${j.health}`} />
                    </Link>
                  ))}
                </span>
                <span className="gl-meter" aria-label={`${l.shootDays} shoot days`}><i style={{ width: `${Math.min(100, (l.shootDays / 20) * 100)}%` }} /></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="free-h" className="portfolio-band">
        <h2 id="free-h" className="band-title">Freelance producers</h2>
        {team.freelancers.length === 0 ? (
          <p className="band-empty">None yet. Tell the studio about one.</p>
        ) : (
          <ul className="face-grid">
            {team.freelancers.map((f) => (
              <li key={f.id} className={`face-card${f.active ? "" : " is-off"}`}>
                <span className="avatar big" aria-hidden="true">{initials(f.name)}</span>
                <strong>{f.name}</strong>
                <span className="rate-pair notation">{Number(f.buy_rate)} → {Number(f.sell_rate)} €</span>
                <span className="load-pill tone-good">+{Number(f.sell_rate) - Number(f.buy_rate)} € / day</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="people-h" className="portfolio-band">
        <h2 id="people-h" className="band-title">Everyone</h2>
        <ul className="face-row">
          {team.people.map((p) => {
            const name = p.full_name ?? p.email;
            return (
              <li key={p.id} title={[name, p.title, p.company].filter(Boolean).join(", ")}>
                <span className={`avatar${p.user_id ? "" : " is-pending"}`} aria-hidden="true">{initials(name)}</span>
                <span className="face-name">{name.split(" ")[0]}</span>
              </li>
            );
          })}
        </ul>
        {profile.is_admin && <p className="faint small"><Link href="/admin">Access and sign-in rules in Admin</Link></p>}
      </section>
    </div>
  );
}
