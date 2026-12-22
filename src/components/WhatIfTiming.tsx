"use client";

import { useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { TIMING_KIND_LABELS, dayLabel } from "@/lib/timings";
import { whatIfTiming, type PlanDate, type PlanRow, type TimingScenario } from "@/lib/what-if/timing";

const STEPS = [1, 2, 3, 5, 7, 14];
const AGENCY = "agency";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const span = ([a, b]: [string, string]) => (a === b ? dayLabel(a, "long") : `${dayLabel(a, "long")} – ${dayLabel(b, "long")}`);

export function WhatIfTiming({
  jobId,
  dates: all,
  start,
}: {
  jobId: string;
  dates: PlanDate[];
  start: { anchor: string | null; days: number | null; mode: "slips" | "longer" | null };
}) {
  const sources = [...new Set(all.map((d) => d.source).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b));
  const hasAgency = all.some((d) => !d.source);
  const asked = all.find((d) => d.id === start.anchor);
  const [who, setWho] = useState<string>(asked ? (asked.source ?? AGENCY) : hasAgency ? AGENCY : (sources[0] ?? AGENCY));
  const dates = all.filter((d) => (who === AGENCY ? !d.source : d.source === who));

  const firstFor = (list: PlanDate[]) => list.find((d) => d.kind === "shoot") ?? list[0];
  const fresh = (list: PlanDate[]): TimingScenario => ({ anchor: firstFor(list)?.id ?? null, mode: "slips", days: 0, protect: null, stays: [] });
  const [s, setS] = useState<TimingScenario>(() => ({
    ...fresh(dates),
    ...(asked ? { anchor: asked.id } : {}),
    days: start.days ?? 0,
    mode: start.mode ?? "slips",
  }));
  const set = (p: Partial<TimingScenario>) => setS((v) => ({ ...v, ...p }));

  if (!all.length) {
    return (
      <div className="empty">
        <p>No dates yet. Once the job has a plan, you can shake it here.</p>
        <Link className="button" href={`/jobs/${jobId}/timings`}>Go to the timings</Link>
      </div>
    );
  }

  const r = whatIfTiming(dates, s);
  const anchor = r.rows.find((x) => x.isAnchor);
  const laterThanAnchor = anchor ? r.rows.filter((x) => x.date.starts_at > anchor.date.starts_at) : [];

  // Once something moves, the dates before it fold away.
  const still = anchor && s.days > 0 ? r.rows.filter((x) => !x.isAnchor && x.date.starts_at < anchor.date.starts_at) : [];
  const row = (x: PlanRow) => (
    <li key={x.date.id} className={`wi-date${x.moved ? " moved" : ""}${x.clash ? " clash" : ""}${x.isAnchor ? " anchor" : ""}`}>
      <span className="wi-date-name">
        <strong>{x.date.title}</strong>
        <span className="faint small">{TIMING_KIND_LABELS[x.date.kind]}{x.protected && s.protect === x.date.id ? " · must not move" : ""}</span>
      </span>
      <span className="wi-date-from">{span(x.from)}</span>
      <span className="wi-date-to">
        {x.moved ? span(x.to) : s.days > 0 ? <span className="faint">same</span> : null}
        {x.moved > 0 && <span className="wi-shift">+{x.moved}</span>}
      </span>
      <span className="wi-date-act">
        {anchor && !x.isAnchor && !x.protected && x.date.starts_at > anchor.date.starts_at && s.days > 0 && (
          <button
            type="button"
            className="wi-moves"
            aria-pressed={!s.stays.includes(x.date.id)}
            onClick={() => set({ stays: s.stays.includes(x.date.id) ? s.stays.filter((i) => i !== x.date.id) : [...s.stays, x.date.id] })}
          >
            {s.stays.includes(x.date.id) ? "Stays" : "Moves"}
          </button>
        )}
      </span>
    </li>
  );

  return (
    <div className="stack-lg">
      <div className="wi-levers">
        {sources.length > 0 && (
          <fieldset className="wi-lever">
            <legend>Whose plan</legend>
            <div className="wi-options">
              {[...(hasAgency ? [AGENCY] : []), ...sources].map((w) => (
                <button key={w} type="button" className="wi-pick" aria-pressed={who === w} onClick={() => { setWho(w); setS(fresh(all.filter((d) => (w === AGENCY ? !d.source : d.source === w)))); }}>
                  {w === AGENCY ? "Agency" : w}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <div className="wi-sentence">
          <label>
            What if
            <select value={s.anchor ?? ""} onChange={(e) => set({ anchor: e.target.value, stays: [], protect: null })}>
              {r.rows.map((x) => <option key={x.date.id} value={x.date.id}>{x.date.title} ({dayLabel(x.from[0], "long")})</option>)}
            </select>
          </label>
          <fieldset className="wi-lever">
            <legend>Happens how</legend>
            <div className="wi-options">
              <button type="button" className="wi-pick" aria-pressed={s.mode === "slips"} onClick={() => set({ mode: "slips" })}>Starts later</button>
              <button type="button" className="wi-pick" aria-pressed={s.mode === "longer"} onClick={() => set({ mode: "longer" })}>Takes longer</button>
            </div>
          </fieldset>
        </div>
        <fieldset className="wi-lever">
          <legend>By how many days</legend>
          <div className="wi-options">
            {STEPS.map((n) => <button key={n} type="button" className="wi-pick" aria-pressed={s.days === n} onClick={() => set({ days: n })}>{n === 7 ? "A week" : n === 14 ? "2 weeks" : n}</button>)}
          </div>
        </fieldset>
        <label>
          Must not move
          <select value={s.protect ?? ""} onChange={(e) => set({ protect: e.target.value || null })}>
            <option value="">Everything may move</option>
            {laterThanAnchor.map((x) => <option key={x.date.id} value={x.date.id}>{x.date.title} ({dayLabel(x.from[0], "long")})</option>)}
          </select>
        </label>
      </div>

      <section aria-label="Result" className="stack">
        <div className="spread">
          <p className="wi-headline" aria-live="polite">{headline(r, s, anchor)}</p>
          {(s.days > 0 || s.protect || s.stays.length > 0) && (
            <button type="button" className="quiet" onClick={() => setS(fresh(dates))}>
              <RotateCcw size={14} aria-hidden="true" /> Start over
            </button>
          )}
        </div>
        {still.length > 0 && (
          <details className="wi-still">
            <summary className="small muted">{still.length} earlier {still.length === 1 ? "date stays" : "dates stay"} where {still.length === 1 ? "it is" : "they are"}</summary>
            <ul className="wi-dates">{still.map(row)}</ul>
          </details>
        )}
        <ul className="wi-dates">{r.rows.filter((x) => !still.includes(x)).map(row)}</ul>
        {r.moved > 0 && (
          <p className="small muted">
            <span className="wi-assumed">Assumed</span> Later dates keep their distance. What would land on a weekend or a German public holiday goes to the next working day; shoots don&apos;t.
          </p>
        )}
      </section>
    </div>
  );
}

function headline(r: ReturnType<typeof whatIfTiming>, s: TimingScenario, anchor: PlanRow | undefined): string {
  if (!anchor || s.days === 0) return "Pick how many days and see what it does to the plan.";
  const change = s.mode === "longer" ? `If “${anchor.date.title}” takes ${days(s.days)} longer` : `If “${anchor.date.title}” starts ${days(s.days)} later`;
  if (r.clashes.length) {
    const guard = r.rows.find((x) => x.date.id === s.protect)!;
    return `${change}, you are ${days(r.short)} short before “${guard.date.title}”. ${r.clashes.length === 1 ? `“${r.clashes[0].date.title}” no longer fits` : `${r.clashes.length} dates no longer fit`}.`;
  }
  if (s.protect) return `${change}, it still fits before “${r.rows.find((x) => x.date.id === s.protect)!.date.title}”.`;
  const end = r.end?.row;
  if (!end || !end.moved) return `${change}, the end of the plan stays where it is.`;
  return `${change}, “${end.date.title}” moves from ${dayLabel(end.from[1], "long")} to ${dayLabel(end.to[1], "long")}.`;
}
