"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight, RotateCcw } from "lucide-react";
import { TableMoney } from "@/components/Money";
import { How, Pick, Tiles } from "@/components/WhatIfParts";
import { COST_CATEGORIES, COST_CATEGORY_LABELS } from "@/lib/costs";
import { formatMoney } from "@/lib/domain";
import { AS_BID, DEFAULT_HOURS, citiesIn, perUnit, whatIfBids, type Scenario, type Unit, type WhatIfBid, type WhatIfColumn, type WhatIfLine } from "@/lib/what-if/bids";
import type { CostCategory } from "@/lib/database.types";

const UNITS: { key: Unit; label: string }[] = [
  { key: "total", label: "Total" },
  { key: "day", label: "Per shoot day" },
  { key: "hour", label: "Per hour" },
];

const same = (a: string | null, b: string | null) => a?.trim().toLowerCase() === b?.trim().toLowerCase();

export function WhatIfBids({
  jobId,
  currency,
  bids,
  past,
  otherCurrency,
  start,
}: {
  jobId: string;
  currency: string;
  bids: WhatIfBid[];
  past: WhatIfBid[];
  otherCurrency: string[];
  start: { city: string | null; days: number | null };
}) {
  const cities = citiesIn(bids);
  const pastCities = citiesIn(past).filter((p) => !cities.some((c) => same(c.city, p.city)));
  const known = [...cities, ...pastCities].find((c) => same(c.city, start.city))?.city ?? null;
  const [s, setS] = useState<Scenario>({ ...AS_BID, city: known, days: start.days });
  const [unit, setUnit] = useState<Unit>("total");
  const [hours, setHours] = useState(DEFAULT_HOURS);
  const [open, setOpen] = useState<CostCategory[]>([]);

  const cols = whatIfBids(bids, s, past);
  const plain = whatIfBids(bids, AS_BID);
  const playing = s.city != null || s.days != null || s.fillGaps || Object.keys(s.overrides).length > 0;
  const set = (p: Partial<Scenario>) => setS((v) => ({ ...v, ...p }));
  const money = (n: number) => formatMoney(Math.round(n), currency);
  const show = (n: number, days: number | null) => {
    const v = perUnit(n, unit, days, hours);
    return v == null ? "–" : money(v);
  };
  const cell = (n: number, days: number | null) => {
    const v = perUnit(n, unit, days, hours);
    return v == null ? "–" : <TableMoney amount={Math.round(v)} currency={currency} />;
  };

  if (cols.length === 0) {
    return (
      <div className="empty">
        <p>No bid has costs yet. Once one does, you can play with it here.</p>
        <Link className="button" href={`/jobs/${jobId}/bids`}>Go to the bids</Link>
      </div>
    );
  }

  const best = cols.reduce((a, c) => (c.after < a.after ? c : a));
  const bestBefore = plain.reduce((a, c) => (c.after < a.after ? c : a));
  const max = Math.max(...cols.map((c) => Math.max(c.before, c.after)));
  const lowest = Math.min(...cols.map((c) => c.after));
  const dayOptions = [...new Set([...bids.map((b) => b.days).filter((d): d is number => d != null && d > 0), 2, 3, 4, 5])].sort((a, b) => a - b);
  const noCity = cols.filter((c) => !c.bidCity).map((c) => c.company);
  const noDays = cols.filter((c) => !c.bidDays).map((c) => c.company);
  const hasGaps = plain.some((c) => c.gaps.length);
  const sections = COST_CATEGORIES.filter((c) => cols.some((x) => x.lines.some((l) => l.category === c)));
  const anyAssumed = cols.some((c) => c.assumed > 0) || (unit === "hour");
  const sources = [...new Set(cols.flatMap((c) => c.lines.filter((l) => l.how === "city").flatMap((l) => l.from)))];

  return (
    <div className="stack-lg">
      <Tiles
        sentence={headline(cols, plain, s, money)}
        tiles={[
          { label: "Lowest", value: best.company, note: `${money(best.after)}${best.id !== bestBefore.id ? `, was ${bestBefore.company}` : ""}`, tone: "good" },
          cols.length > 1 && { label: "Apart", value: money(spread(cols)), note: playing ? `was ${money(spread(plain))}` : "highest to lowest" },
          cols.some((c) => c.assumed > 0) && { label: "Assumed", value: money(Math.max(...cols.map((c) => c.assumed))), note: "at most, in one bid", tone: "assumed" },
        ]}
      />
      <div className="wi-levers">
        <fieldset className="wi-lever">
          <legend>Everyone shoots in</legend>
          <div className="wi-options">
            <Pick on={s.city == null} onClick={() => set({ city: null })}>Where they bid</Pick>
            {cities.map((c) => <Pick key={c.city} on={same(s.city, c.city)} onClick={() => set({ city: c.city })}>{c.city}</Pick>)}
            {pastCities.map((c) => (
              <Pick key={c.city} on={same(s.city, c.city)} onClick={() => set({ city: c.city })}>
                {c.city} <span className="faint">from {c.from[0]}{c.from.length > 1 ? ` +${c.from.length - 1}` : ""}</span>
              </Pick>
            ))}
          </div>
        </fieldset>
        <fieldset className="wi-lever">
          <legend>Shoot days</legend>
          <div className="wi-options">
            <Pick on={s.days == null} onClick={() => set({ days: null })}>As bid</Pick>
            {dayOptions.map((d) => <Pick key={d} on={s.days === d} onClick={() => set({ days: d })}>{d}</Pick>)}
          </div>
        </fieldset>
        {hasGaps && (
          <label className="wi-check">
            <input type="checkbox" checked={s.fillGaps} onChange={(e) => set({ fillGaps: e.target.checked })} />
            Fill what a bid leaves out with the other bids&apos; middle figure
          </label>
        )}
        {playing && (
          <button type="button" className="quiet wi-reset" onClick={() => setS(AS_BID)}>
            <RotateCcw size={14} aria-hidden="true" /> Start over
          </button>
        )}
      </div>

      <section aria-label="Result" className="stack">
        <ul className="wi-bars">
          {cols.map((c) => {
            const diff = c.after - c.before;
            return (
              <li key={c.id} className="wi-bar">
                <div className="wi-who">
                  <strong>{c.company}</strong>
                  <span className="muted small">
                    {c.bidCity ?? "City not set"}
                    {s.city && !same(c.bidCity, s.city) ? ` → ${s.city}` : ""}
                    {c.days ? ` · ${c.days} ${c.days === 1 ? "day" : "days"}` : ""}
                  </span>
                </div>
                <div className="wi-track" aria-hidden="true">
                  <span className="wi-fill" style={{ width: `${(100 * c.after) / max}%` }}>
                    {c.assumed > 0 && <span className="wi-hatch" style={{ width: `${Math.min(100, (100 * c.assumed) / c.after)}%` }} />}
                  </span>
                  {playing && <span className="wi-mark" style={{ left: `${(100 * c.before) / max}%` }} />}
                </div>
                <div className="wi-figure">
                  <strong className={cols.length > 1 && c.after === lowest ? "low" : undefined}>{show(c.after, c.days)}</strong>
                  <span className="small muted">
                    {!playing ? "as bid" : Math.abs(diff) < 1 ? "no change" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff))}`}
                    {playing && c.basis === "quoted" && " · their own price"}
                  </span>
                  {c.assumed > 0 && <span className="wi-assumed">{money(c.assumed)} assumed</span>}
                </div>
              </li>
            );
          })}
        </ul>
        {(noCity.length > 0 || noDays.length > 0) && (
          <p className="small muted">
            {noCity.length > 0 && <>{list(noCity)}: no shoot city on the bid. </>}
            {noDays.length > 0 && <>{list(noDays)}: no shoot days on the bid, so no figure per day. </>}
            <Link href={`/jobs/${jobId}/bids`}>Add it on the bid</Link>
          </p>
        )}
        {otherCurrency.length > 0 && <p className="small muted">{list(otherCurrency)} {otherCurrency.length === 1 ? "is" : "are"} not in {currency}, so left out here.</p>}
        {(playing || anyAssumed) && (
          <How>
            {sources.length > 0 && <p>{s.city} figures come from {list(sources)}.</p>}
            {cols.some((c) => c.assumed > 0) && <p><span className="wi-key" aria-hidden="true" /> Striped is assumed: no real figure covers it.</p>}
            {playing && <p>Shoot costs move with the city. The director, the vendor&apos;s own team and post stay as bid. For a real price, the vendor has to bid again.</p>}
          </How>
        )}
      </section>

      <section aria-label="Line by line" className="stack">
        <div className="spread">
          <div className="wi-options" role="group" aria-label="Show figures">
            {UNITS.map((u) => <Pick key={u.key} on={unit === u.key} onClick={() => setUnit(u.key)}>{u.label}</Pick>)}
          </div>
          {unit === "hour" && (
            <label className="wi-check">
              <input type="number" min={1} max={24} value={hours} onChange={(e) => setHours(Math.min(24, Math.max(1, Number(e.target.value) || DEFAULT_HOURS)))} />
              hours a shoot day <span className="wi-assumed">assumed</span>
            </label>
          )}
        </div>
        <div className="table-wrap">
          <table className="compare wi-table">
            <thead>
              <tr>
                <th scope="col">Cost line</th>
                {cols.map((c) => <th key={c.id} scope="col">{c.company}</th>)}
              </tr>
            </thead>
            <tbody>
              {sections.map((cat) => {
                const isOpen = open.includes(cat);
                const labels = labelsOf(cols, cat);
                return (
                  <Fragment key={cat}>
                    <tr>
                      <th scope="row">
                        <button type="button" className="wi-section" aria-expanded={isOpen} onClick={() => setOpen((o) => (isOpen ? o.filter((x) => x !== cat) : [...o, cat]))}>
                          <ChevronRight size={14} aria-hidden="true" /> {COST_CATEGORY_LABELS[cat]}
                        </button>
                      </th>
                      {cols.map((c) => {
                        const ls = c.lines.filter((l) => l.category === cat);
                        const sum = ls.reduce((a, l) => a + l.after, 0);
                        return (
                          <td key={c.id} className={ls.some((l) => l.assumed) ? "assumed" : undefined}>
                            {ls.length ? cell(sum, c.days) : <span className="faint">–</span>}
                          </td>
                        );
                      })}
                    </tr>
                    {isOpen && labels.map(({ key, label }) => {
                      const shoot = cols.flatMap((c) => c.lines).find((l) => l.key === key)?.shoot ?? false;
                      return (
                        <tr key={key} className="wi-line">
                          <th scope="row">
                            <span className="wi-line-name">{label ?? "Whole section"}</span>
                            <button
                              type="button"
                              className="wi-moves"
                              aria-pressed={shoot}
                              title="Does this cost depend on where and how long the shoot is?"
                              onClick={() => set({ overrides: { ...s.overrides, [key]: !shoot } })}
                            >
                              {shoot ? "Shoot cost" : "Stays with vendor"}
                            </button>
                          </th>
                          {cols.map((c) => {
                            const l = c.lines.find((x) => x.key === key);
                            return (
                              <td key={c.id} className={l?.assumed ? "assumed" : undefined}>
                                {l ? cell(l.after, c.days) : <span className="faint">–</span>}
                                {l && note(l, s) && <span className="wi-note">{note(l, s)}</span>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="sub-row">
                <td>Shoot costs</td>
                {cols.map((c) => <td key={c.id}>{cell(c.shootCosts, c.days)}</td>)}
              </tr>
              <tr>
                <td>Total, after discount</td>
                {cols.map((c) => <td key={c.id} className={cols.length > 1 && c.after === lowest ? "low" : undefined}>{cell(c.after, c.days)}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join("; ")} and ${names[names.length - 1]}`);

function labelsOf(cols: WhatIfColumn[], cat: CostCategory) {
  const out = new Map<string, string | null>();
  for (const c of cols) for (const l of c.lines) if (l.category === cat && !out.has(l.key)) out.set(l.key, l.label);
  return [...out].map(([key, label]) => ({ key, label }));
}

// Where a figure comes from, in a few words.
function note(l: WhatIfLine, s: Scenario): string | null {
  switch (l.how) {
    case "city": return l.assumed ? `assumed from ${l.from.join(", ")}` : `from ${l.from.join(", ")}`;
    case "no_match": return `assumed as bid, no ${s.city} figure`;
    case "days": return "assumed, scaled by days";
    case "filled": return "assumed, not in the bid";
    case "share": return "assumed, same share";
    default: return null;
  }
}

const spread = (c: WhatIfColumn[]) => Math.max(...c.map((x) => x.after)) - Math.min(...c.map((x) => x.after));

function headline(cols: WhatIfColumn[], plain: WhatIfColumn[], s: Scenario, money: (n: number) => string): string {
  const rank = (c: WhatIfColumn[]) => [...c].sort((a, b) => a.after - b.after);
  const now = rank(cols);
  const then = rank(plain);
  const gap = (r: WhatIfColumn[]) => r[r.length - 1].after - r[0].after;
  if (cols.length === 1) return `${now[0].company}: ${money(now[0].after)}`;
  const ask = [s.city && `in ${s.city}`, s.days && `for ${s.days} ${s.days === 1 ? "day" : "days"}`].filter(Boolean).join(" ");
  if (!ask) return `As they stand, ${now[0].company} is lowest and the bids are ${money(gap(now))} apart.`;
  const lead = now[0].id === then[0].id ? `${now[0].company} would still be lowest` : `${now[0].company} would be lowest, not ${then[0].company}`;
  return `If everyone shot ${ask}, ${lead}. The bids would be ${money(gap(now))} apart instead of ${money(gap(then))}.`;
}
