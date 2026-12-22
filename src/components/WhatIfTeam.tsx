"use client";

import { useState } from "react";
import Link from "next/link";
import { formatMoney } from "@/lib/domain";
import { dayLabel } from "@/lib/timings";
import type { PortfolioJob } from "@/lib/portfolio";
import { affected, coverFor, daysOf, workingDays, type Freelancer } from "@/lib/what-if/team";

export function WhatIfTeam({
  jobId,
  jobs,
  people,
  freelancers,
  today,
}: {
  jobId: string;
  jobs: PortfolioJob[];
  people: { id: string; name: string }[];
  freelancers: (Freelancer & { currency: string })[];
  today: string;
}) {
  const job = jobs.find((j) => j.id === jobId);
  const last = job?.dates.flatMap(daysOf).reduce((m, d) => (d > m ? d : m), today) ?? today;
  const [away, setAway] = useState(job?.producers[0]?.id ?? "");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(last);
  const [typed, setTyped] = useState<string | null>(null);

  if (!job || !job.producers.length) {
    return (
      <div className="empty">
        <p>{job ? "This job has no producer yet." : "This job is closed, so there is nothing left to cover."}</p>
        <Link className="button" href={`/jobs/${jobId}/team`}>Go to the team</Link>
      </div>
    );
  }

  const s = { away, from, to: to < from ? from : to };
  const dates = affected(job, s);
  const cover = coverFor(jobs, jobId, people, s, today);
  const name = job.producers.find((p) => p.id === away)?.name ?? "The producer";
  const counted = workingDays(s.from, s.to);
  const days = typed == null ? counted : Math.max(0, Number(typed) || 0);
  const free = cover.filter((c) => !c.clashes.length && c.after.tone !== "bad" && c.after.tone !== "warn");
  const best = free[0];

  return (
    <div className="stack-lg">
      <div className="wi-levers">
        <fieldset className="wi-lever">
          <legend>Who is away</legend>
          <div className="wi-options">
            {job.producers.map((p) => <button key={p.id} type="button" className="wi-pick" aria-pressed={p.id === away} onClick={() => setAway(p.id)}>{p.name}</button>)}
          </div>
        </fieldset>
        <div className="wi-sentence">
          <label>From<input type="date" value={from} min={today} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label>Until<input type="date" value={s.to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
      </div>

      <section aria-label="Result" className="stack">
        <p className="wi-headline" aria-live="polite">
          {`If ${name} is away, ${dates.length === 0 ? "no planned date is affected" : `${dates.length} ${dates.length === 1 ? "date needs" : "dates need"} someone else`}. `}
          {best ? `${best.name} could take it.` : cover.length ? "Nobody on the team is clear for it." : "There is no other producer in the tool yet."}
        </p>
        {dates.length > 0 && <p className="small muted">{dates.slice(0, 6).map((d) => `${d.title} (${dayLabel(daysOf(d)[0], "long")})`).join(", ")}{dates.length > 6 ? ` and ${dates.length - 6} more` : ""}</p>}
        <ul className="wi-bars" aria-label="The team">
          {cover.map((c) => (
            <li key={c.id} className="wi-bar wi-right">
              <div className="wi-who"><strong>{c.name}</strong><span className="small muted">{c.jobsNow} {c.jobsNow === 1 ? "job" : "jobs"} now</span></div>
              <div className="wi-whys small">
                {c.clashes.length === 0 ? "No clash with their own jobs" : c.clashes.slice(0, 3).map((x) => <span key={x.day} className={x.shoot ? "bad-text" : undefined}>{dayLabel(x.day, "long")}: {x.title}</span>)}
                {c.clashes.length > 3 && <span className="muted">and {c.clashes.length - 3} more days</span>}
              </div>
              <div className="wi-figure"><span className={`load-pill tone-${c.after.tone}`}>{c.after.verdict}</span></div>
            </li>
          ))}
        </ul>
        <p className="small muted">Goes by the jobs and dates in the tool. Holidays and other absences aren&apos;t recorded here yet.</p>
      </section>

      <section aria-label="Freelancers" className="stack">
        <div className="spread">
          <h2>Bring in a freelancer</h2>
          <label className="wi-check">
            <input type="number" min={0} max={400} value={typed ?? counted} onChange={(e) => setTyped(e.target.value)} /> days
            {typed == null && <span className="wi-assumed">assumed: every working day</span>}
          </label>
        </div>
        {freelancers.length === 0 ? <p className="muted">No freelance producers in the tool yet.</p> : (
          <ul className="wi-bars">
            {freelancers.map((f) => (
              <li key={f.id} className="wi-bar wi-right">
                <div className="wi-who"><strong>{f.name}</strong><span className="small muted">{formatMoney(f.buy, f.currency)} bought, {formatMoney(f.sell, f.currency)} sold a day</span></div>
                <div className="wi-whys small">Costs {formatMoney(f.buy * days, f.currency)}, the client pays {formatMoney(f.sell * days, f.currency)}</div>
                <div className="wi-figure"><strong className={f.sell < f.buy ? "bad-text" : undefined}>{formatMoney((f.sell - f.buy) * days, f.currency)}</strong><span className="small muted">margin</span></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
