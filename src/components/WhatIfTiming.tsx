"use client";

import { useState } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { TIMING_KIND_LABELS, dayLabel } from "@/lib/timings";
import { How, Pick, Tiles, type Tile } from "@/components/WhatIfParts";
import { daysBetween, whatIfTiming, type PlanDate, type PlanRow, type TimingScenario } from "@/lib/what-if/timing";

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
  // One shared scale, so a row shows where it was and where it lands.
  const drawn = r.rows.filter((x) => !still.includes(x));
  const from = drawn.reduce((m, x) => (x.from[0] < m ? x.from[0] : m), drawn[0].from[0]);
  const to = drawn.reduce((m, x) => (x.to[1] > m ? x.to[1] : m), drawn[0].to[1]);
  const length = daysBetween(from, to) + 1;
  const place = ([a, b]: [string, string]) => ({ left: `${Math.max(0, (100 * daysBetween(from, a)) / length)}%`, width: `${(100 * (daysBetween(a, b) + 1)) / length}%` });
  const row = (x: PlanRow, bars = true) => (
    <li key={x.date.id} className={`wi-date${x.moved ? " moved" : ""}${x.clash ? " clash" : ""}${x.isAnchor ? " anchor" : ""}`}>
      <span className="wi-date-name">
        <strong>{x.date.title}</strong>
        {(!bars || s.protect === x.date.id) && <span className="faint small">{s.protect === x.date.id ? "Must not move" : TIMING_KIND_LABELS[x.date.kind]}</span>}
      </span>
      {bars && (
        <span className="wi-lane" aria-hidden="true">
          {x.moved > 0 && <span className="wi-was" style={place(x.from)} />}
          <span className="wi-now" style={place(x.to)} />
        </span>
      )}
      <span className="wi-date-to" title={x.moved ? `Was ${span(x.from)}` : undefined}>
        {span(x.to)}
        {x.moved > 0 && <span className="sr-only"> (was {span(x.from)})</span>}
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
      <Tiles sentence={headline(r, s, anchor)} tiles={tiles(r, s)} />
      <div className="wi-levers">
        {sources.length > 0 && (
          <fieldset className="wi-lever">
            <legend>Whose plan</legend>
            <div className="wi-options">
              {[...(hasAgency ? [AGENCY] : []), ...sources].map((w) => (
                <Pick key={w} on={who === w} onClick={() => { setWho(w); setS(fresh(all.filter((d) => (w === AGENCY ? !d.source : d.source === w)))); }}>
                  {w === AGENCY ? "Agency" : w}
                </Pick>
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
              <Pick on={s.mode === "slips"} onClick={() => set({ mode: "slips" })}>Starts later</Pick>
              <Pick on={s.mode === "longer"} onClick={() => set({ mode: "longer" })}>Takes longer</Pick>
            </div>
          </fieldset>
        </div>
        <fieldset className="wi-lever">
          <legend>By how many days</legend>
          <div className="wi-options">
            {STEPS.map((n) => <Pick key={n} on={s.days === n} onClick={() => set({ days: n })}>{n === 7 ? "A week" : n === 14 ? "2 weeks" : n}</Pick>)}
          </div>
        </fieldset>
        <label>
          Must not move
          <select value={s.protect ?? ""} onChange={(e) => set({ protect: e.target.value || null })}>
            <option value="">Everything may move</option>
            {laterThanAnchor.map((x) => <option key={x.date.id} value={x.date.id}>{x.date.title} ({dayLabel(x.from[0], "long")})</option>)}
          </select>
        </label>
        {(s.days > 0 || s.protect || s.stays.length > 0) && (
          <button type="button" className="quiet wi-reset" onClick={() => setS(fresh(dates))}>
            <RotateCcw size={14} aria-hidden="true" /> Start over
          </button>
        )}
      </div>

      <section aria-label="Result" className="stack">
        <ul className="wi-dates">{drawn.map((x) => row(x))}</ul>
        {still.length > 0 && (
          <How title={`${still.length} earlier ${still.length === 1 ? "date" : "dates"}, not affected`}>
            <ul className="wi-dates">{still.map((x) => row(x, false))}</ul>
          </How>
        )}
        {r.moved > 0 && (
          <How>
            <p><span className="wi-assumed">Assumed</span> Later dates keep their distance. What would land on a weekend or a German public holiday goes to the next working day; shoots don&apos;t.</p>
          </How>
        )}
      </section>
    </div>
  );
}

function tiles(r: ReturnType<typeof whatIfTiming>, s: TimingScenario): Tile[] {
  if (s.days === 0) return [{ label: "Plan", value: "As it is", note: "pick how many days" }];
  const end = r.end?.row;
  const out: Tile[] = [];
  if (s.protect) {
    const guard = r.rows.find((x) => x.date.id === s.protect)!;
    out.push(r.clashes.length ? { label: `Before ${guard.date.title}`, value: `${days(r.short)} short`, note: `${r.clashes.length} ${r.clashes.length === 1 ? "date doesn't" : "dates don't"} fit`, tone: "bad" } : { label: `Before ${guard.date.title}`, value: "Fits", tone: "good" });
  }
  if (end) out.push({ label: end.date.title, value: dayLabel(end.to[1], "long"), note: end.moved ? `was ${dayLabel(end.from[1], "long")}` : "no change" });
  out.push({ label: "Dates that move", value: r.moved });
  return out;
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
