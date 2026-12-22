"use client";

import { Fragment, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, ListFilter, Percent, ScanSearch } from "lucide-react";
import { TableMoney } from "@/components/Money";
import { formatMoney } from "@/lib/domain";
import { SHEET_SECTIONS, type SheetColumn, type SheetLine, type SheetSection } from "@/lib/sheet";
import { baseColumn, baseFor, bidOf, citiesOf, difference, inView, outliers, shareAt, valueAt, type Baseline, type Outlier, type RowKey } from "@/lib/sheet-analysis";
import type { CostCategory } from "@/lib/database.types";

// The triple bid sheet: 18 numbered rows, one double column per vendor (the
// lettered amounts, then the section's sum). Every place that shows or
// compares bids uses this one table, so they always read the same way.

type Depth = "sections" | "rows" | "lines";
const DEPTHS: { key: Depth; label: string }[] = [
  { key: "sections", label: "18 rows" },
  { key: "rows", label: "With a, b, c" },
  { key: "lines", label: "Every line" },
];

export type SheetExtra = { label: string; amounts: Record<string, number> };

export function BidSheet({
  cols,
  currency,
  extras = [],
  budget = null,
  start = "rows",
  details = true,
  colours = false,
  approve = false,
  sumLabel = "Final sum",
  lineAction,
  analyse = false,
}: {
  cols: SheetColumn[];
  currency: string;
  // Additional costs under the 18 rows, per vendor.
  extras?: SheetExtra[];
  budget?: number | null;
  start?: Depth;
  // Off where only the sheet itself may be seen, as for the client.
  details?: boolean;
  colours?: boolean;
  approve?: boolean;
  sumLabel?: string;
  lineAction?: (category: CostCategory, line: SheetLine) => React.ReactNode;
  // Percentages, comparisons, filters and outliers. For the production side.
  analyse?: boolean;
}) {
  const [depth, setDepth] = useState<Depth>(start);
  const [toggled, setToggled] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [versions, setVersions] = useState<string[]>([]);
  const [categories, setCategories] = useState<CostCategory[]>([]);
  const [filtering, setFiltering] = useState(false);
  const [shares, setShares] = useState(false);
  const [against, setAgainst] = useState("none");
  const [inMoney, setInMoney] = useState(false);
  const [finding, setFinding] = useState(false);
  const [threshold, setThreshold] = useState(0.25);
  const [onlyOutliers, setOnlyOutliers] = useState(false);
  const [allFound, setAllFound] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  const shown = inView(cols, { hidden, cities, versions });
  const extraSum = (c: SheetColumn) => extras.reduce((a, e) => a + (e.amounts[bidOf(c)] ?? 0), 0);
  const hasEarlier = cols.some((c) => c.earlier?.length);
  const base: Baseline =
    against === "budget" && budget != null ? { kind: "budget", amount: budget }
    : against === "previous" && hasEarlier ? { kind: "previous" }
    : against === "average" || against === "lowest" ? { kind: against }
    : cols.some((c) => c.id === against) ? { kind: "bid", id: against }
    : { kind: "none" };
  const comparing = base.kind !== "none";
  const baseName =
    base.kind === "average" ? "Average" : base.kind === "lowest" ? "Lowest" : base.kind === "budget" ? "Budget" : base.kind === "previous" ? "previous version" : base.kind === "bid" ? cols.find((c) => c.id === base.id)!.vendor : "";
  // Average, lowest and budget get a column of their own.
  const baseCol = base.kind === "average" || base.kind === "lowest" || base.kind === "budget";
  const beside = shares || comparing;
  const found = finding ? outliers(shown, cols, base, threshold, { extras: extraSum, categories }) : [];
  const flagged = new Set(found.map((o) => `${o.id}|${o.key}`));
  const foundRows = new Set(found.flatMap((o) => [o.key, o.category as string]));
  const only = finding && onlyOutliers;
  const sections = SHEET_SECTIONS.filter((s) => (!categories.length || categories.includes(s.category)) && (!only || foundRows.has(s.category)));
  const partial = categories.length > 0 || only;
  const sumKey = `sum:${sections.map((s) => s.category).join(",")}`;
  const filters = hidden.length + cities.length + versions.length + categories.length;
  const vendors = shown.length + (baseCol ? 1 : 0);
  const span = vendors * 2;

  // A row is open when the chosen depth opens it, unless it was tapped.
  const isOpen = (key: string, byDepth: boolean) => byDepth !== toggled.includes(key);
  const toggle = (key: string) => setToggled((t) => (t.includes(key) ? t.filter((k) => k !== key) : [...t, key]));

  const money = (n: number, c: SheetColumn) => {
    if (c.scale === null) return <span className="faint">–</span>;
    const v = Math.round(n * (c.scale ?? 1) * 100) / 100;
    return v === 0 ? <span className="zero">0</span> : <TableMoney amount={c.scale === undefined ? v : Math.round(v)} currency={currency} />;
  };
  const tone = (values: (number | null)[], i: number) => {
    if (!colours) return "";
    const real = values.filter((v, j): v is number => v != null && v > 0 && !shown[j].declined);
    const v = values[i];
    if (real.length < 2 || v == null || v <= 0 || shown[i].declined) return "";
    const low = Math.min(...real);
    const high = Math.max(...real);
    return low === high ? "" : v === low ? " low" : v === high ? " high" : "";
  };
  const scaled = shown.some((c) => c.scale !== undefined);
  // What stands next to a figure: its share of the bid and how far it is off.
  const note = (c: SheetColumn, key: RowKey) => {
    if (!beside) return null;
    const share = shares && key !== "extras" && key !== "final" ? shareAt(c, key) : null;
    const d = comparing ? difference(valueAt(c, key, extraSum), baseFor(base, key, c, shown, cols, extraSum)) : null;
    if (share == null && !d) return null;
    // A bigger discount is good news, a bigger cost isn't.
    const worse = key === "discount" ? -1 : 1;
    const flat = d != null && (inMoney ? Math.abs(d.abs) < 0.5 : d.pct != null && Math.abs(d.pct) < 0.0005);
    return (
      <>
        {share != null && share !== 0 && <span className="bs-share">{percent(share)}</span>}
        {d && !(d.abs === 0 && valueAt(c, key, extraSum) === 0) && (
          <span className={`bs-diff${flat || valueAt(c, key, extraSum) === 0 ? "" : d.abs * worse > 0 ? " up" : " down"}`}>
            {flat ? "=" : inMoney || d.pct == null ? signed(d.abs, currency) : `${d.pct > 0 ? "+" : "−"}${percent(Math.abs(d.pct))}`}
          </span>
        )}
      </>
    );
  };
  // On a phone each bid has one narrow column, so the note goes under the figure.
  const under = (c: SheetColumn, key: RowKey) => (beside ? <span className="bs-under">{note(c, key)}</span> : null);
  const baseCell = (key: RowKey | null) => {
    if (!baseCol) return null;
    const v = key ? baseColumn(base, key, shown, extraSum) : null;
    const assumed = base.kind === "budget" && key !== "final";
    return <td colSpan={2} className={`bs-base${v != null && assumed ? " assumed" : ""}`}>{v == null ? null : <TableMoney amount={Math.round(v)} currency={currency} />}</td>;
  };
  const final = shown.map((c) => c.total + extraSum(c));
  const anyContingency = shown.some((c) => c.contingency > 0);
  const secondYear = shown.some((c) => c.secondYear != null);
  const comments = shown.filter((c) => c.comments);

  const fact = (label: string, value: (c: SheetColumn) => React.ReactNode) => (
    <tr className="bs-fact">
      <th scope="row">{label}</th>
      {baseCell(null)}
      {shown.map((c) => <td key={c.id} colSpan={2}>{value(c) || <span className="faint">–</span>}</td>)}
    </tr>
  );
  // A row with one figure per vendor, in the sum column.
  const plain = (label: React.ReactNode, value: (c: SheetColumn, i: number) => React.ReactNode, cls = "", left?: (c: SheetColumn) => React.ReactNode, tones?: number[], key: RowKey | null = null) => (
    <tr className={cls || undefined}>
      <th scope="row">{label}</th>
      {baseCell(key)}
      {shown.map((c, i) => (
        <Fragment key={c.id}>
          <td className="bs-a">{left?.(c)}{key && <span className="bs-beside">{note(c, key)}</span>}</td>
          <td className={`bs-s${tones ? tone(tones, i) : ""}`}>{value(c, i)}{key && under(c, key)}</td>
        </Fragment>
      ))}
    </tr>
  );

  const bidsInView = new Set(shown.filter((c) => !c.declined).map(bidOf)).size;
  const toggleBid = (id: string) => {
    if (!hidden.includes(id) && hidden.length === cols.length - 1) return; // one always stays
    setHidden(flip(hidden, id));
  };
  const clear = () => { setHidden([]); setCities([]); setVersions([]); setCategories([]); };
  // Opens the row an outlier is in and brings it into view.
  const show = (o: Outlier) => {
    const [category, sub] = o.key.split(":");
    if (sub && !isOpen(category, depth !== "sections")) toggle(category);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.current?.querySelector(`[data-row="${o.key}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })));
  };

  const linesRow = (section: SheetSection, sub: string) => (
    <tr className="bs-lines" key={`${section.category}${sub}-lines`}>
      <th scope="row"><span className="sr-only">Lines in {section.label}</span></th>
      {baseCell(null)}
      {shown.map((c) => {
        const cell = c.cells[section.category];
        const lines = cell?.lines[sub] ?? [];
        const first = !section.subs.length || section.subs[0].key === sub;
        return (
          <td key={c.id} colSpan={2}>
            {lines.length > 0 ? (
              <ul>
                {lines.map((l, i) => (
                  <li key={i} className={l.assumed ? "assumed" : undefined}>
                    <span className="bs-line-name">{l.label}</span>
                    <span className="bs-line-sum">{money(l.amount, c)}</span>
                    {l.qty !== 1 && <span className="bs-line-how">{String(l.qty)} × {formatMoney(l.rate, currency)}</span>}
                    {l.note && <span className="bs-line-how">{l.note}</span>}
                    {lineAction?.(section.category, l)}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="faint small">{cell && cell.status === "quoted" && cell.amount > 0 && !Object.keys(cell.lines).length ? "Only a total in this bid" : "–"}</span>
            )}
            {first && cell?.note && <p className="bs-note">{cell.note}</p>}
          </td>
        );
      })}
    </tr>
  );

  const sumCell = (section: SheetSection) => {
    const values = shown.map((c) => (c.cells[section.category]?.status === "quoted" ? c.cells[section.category]!.amount : null));
    return function sum(c: SheetColumn, i: number) {
      const cell = c.cells[section.category];
      const cls = `bs-s${tone(values, i)}${cell?.assumed ? " assumed" : ""}${flagged.has(`${c.id}|${section.category}`) ? " out" : ""}`;
      if (cell?.status === "excluded") return <td className={`${cls} none`}>Not included</td>;
      if (cell?.status === "separate") return <td className={`${cls} none`}>Separate</td>;
      return <td className={cls}>{cell ? money(cell.amount, c) : <span className="zero">0</span>}{under(c, section.category)}</td>;
    };
  };

  return (
    <div className="bs">
      <div className="bs-tools no-print">
        <div className="wi-options" role="group" aria-label="How much detail">
          {DEPTHS.filter((d) => details || d.key !== "lines").map((d) => (
            <button key={d.key} type="button" className="wi-pick" aria-pressed={depth === d.key} onClick={() => { setDepth(d.key); setToggled([]); }}>{d.label}</button>
          ))}
        </div>
        {analyse ? (
          <div className="bs-analyse">
            <button type="button" className="wi-pick" aria-pressed={shares} onClick={() => setShares(!shares)}><Percent size={14} aria-hidden="true" /> of total</button>
            {(cols.length > 1 || hasEarlier || budget != null) && (
              <div className="bs-against">
                <span id="bs-against">Compare to</span>
                <select aria-labelledby="bs-against" value={comparing ? against : "none"} onChange={(e) => setAgainst(e.target.value)}>
                  <option value="none">Nothing</option>
                  {hasEarlier && <option value="previous">Previous version</option>}
                  {cols.length > 1 && <option value="average">Average</option>}
                  {cols.length > 1 && <option value="lowest">Lowest in each row</option>}
                  {budget != null && !scaled && <option value="budget">Budget</option>}
                  {cols.length > 1 && <optgroup label="A bid">{cols.map((c) => <option key={c.id} value={c.id}>{c.vendor}</option>)}</optgroup>}
                </select>
              </div>
            )}
            {comparing && (
              <div className="wi-options" role="group" aria-label="Show the difference in">
                <button type="button" className="wi-pick" aria-pressed={!inMoney} onClick={() => setInMoney(false)}>± %</button>
                <button type="button" className="wi-pick" aria-pressed={inMoney} onClick={() => setInMoney(true)}>± {currency}</button>
              </div>
            )}
            <button type="button" className="wi-pick" aria-expanded={filtering} aria-pressed={filters > 0} onClick={() => setFiltering(!filtering)}><ListFilter size={14} aria-hidden="true" /> Filter{filters > 0 && ` (${filters})`}</button>
            {(cols.length > 1 || hasEarlier) && (
              <button type="button" className="wi-pick" aria-pressed={finding} onClick={() => { setFinding(!finding); setOnlyOutliers(false); setAllFound(false); }}><ScanSearch size={14} aria-hidden="true" /> Outliers</button>
            )}
          </div>
        ) : (
          cols.length > 2 && <Chips label="Bids shown" all={cols.map((c) => ({ key: c.id, label: c.vendor }))} on={(k) => !hidden.includes(k)} onPick={toggleBid} />
        )}
      </div>
      {analyse && filtering && (
        <div className="bs-filter no-print">
          {cols.length > 1 && <Chips title="Bids" label="Bids shown" all={cols.map((c) => ({ key: c.id, label: c.vendor }))} on={(k) => !hidden.includes(k)} onPick={toggleBid} />}
          {citiesOf(cols).length > 1 && <Chips title="City" all={citiesOf(cols).map((c) => ({ key: c, label: c }))} on={(k) => cities.includes(k)} onPick={(k) => setCities(flip(cities, k))} />}
          {hasEarlier && <Chips title="Earlier versions" all={cols.flatMap((c) => (c.earlier ?? []).map((e) => ({ key: e.id, label: `${c.vendor} v${e.version}` })))} on={(k) => versions.includes(k)} onPick={(k) => setVersions(flip(versions, k))} />}
          <Chips title="Categories" all={SHEET_SECTIONS.map((x) => ({ key: x.category, label: `${x.no}. ${x.label}` }))} on={(k) => categories.includes(k as CostCategory)} onPick={(k) => setCategories(flip(categories, k as CostCategory))} />
          {filters > 0 && <button type="button" className="quiet bs-clear" onClick={clear}>Clear filters</button>}
        </div>
      )}
      {finding && (
        <div className="bs-found no-print">
          <div className="bs-found-head">
            <h3>{found.length} {found.length === 1 ? "outlier" : "outliers"} <span className="muted">against {comparing ? (baseName === "Average" || baseName === "Lowest" || baseName === "Budget" ? `the ${baseName.toLowerCase()}` : baseName === "previous version" ? "the previous version" : baseName) : bidsInView > 2 ? "the middle bid" : "the other bid"}</span></h3>
            <div className="wi-options" role="group" aria-label="Off by at least">
              {[0.1, 0.25, 0.5].map((t) => <button key={t} type="button" className="wi-pick" aria-pressed={threshold === t} onClick={() => setThreshold(t)}>{t * 100} %+</button>)}
              {found.length > 0 && <button type="button" className="wi-pick" aria-pressed={onlyOutliers} onClick={() => setOnlyOutliers(!onlyOutliers)}>Only these rows</button>}
            </div>
          </div>
          {found.length > 0 && (
            <ol>
              {(allFound ? found : found.slice(0, 6)).map((o) => (
                <li key={`${o.id}|${o.key}`}>
                  <button type="button" onClick={() => show(o)}>
                    <span className="bs-found-what"><strong>{o.no}. {o.label}</strong><span>{o.vendor}</span></span>
                    <span className="bs-found-bar" aria-hidden="true"><i className={foundTone(o)} style={{ width: `${Math.max(3, (Math.abs(o.abs) / Math.abs(found[0].abs)) * 100)}%` }} /></span>
                    <span className={`bs-found-sum ${foundTone(o)}`}>
                      <strong>{signed(o.abs, currency)}</strong>
                      <span>{o.kind === "missing" ? "not in this bid" : o.kind === "only" ? "only in this bid" : `${o.abs > 0 ? "+" : "−"}${percent(Math.abs(o.pct ?? 0))}`}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {found.length > 6 && <button type="button" className="quiet" onClick={() => setAllFound(!allFound)}>{allFound ? "Show the biggest 6" : `Show all ${found.length}`}</button>}
        </div>
      )}
      {shown.length === 0 ? (
        <div className="bs-empty"><p className="muted">No bid matches these filters.</p><button type="button" onClick={clear}>Clear filters</button></div>
      ) : (
      <div className="table-wrap bs-wrap" ref={wrap}>
        <table className={`bs-table${beside ? " noted" : ""}`} style={{ "--vendors": vendors } as React.CSSProperties}>
          <thead>
            <tr>
              <th scope="col">Production Company</th>
              {baseCol && <th scope="col" colSpan={2} className="bs-base">{baseName}{base.kind === "budget" && <span className="bs-tag">rows assumed</span>}</th>}
              {shown.map((c) => (
                <th key={c.id} scope="col" colSpan={2}>
                  {c.href ? <Link href={c.href}>{c.vendor}</Link> : c.vendor}
                  {c.tag && <span className="bs-tag">{c.tag}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fact("Director", (c) => c.facts.director)}
            {fact("DOP", (c) => c.facts.dop)}
            {fact("Shooting Days", (c) => c.facts.days)}
            {fact("Shooting Location", (c) => c.facts.location)}
            {fact("Format", (c) => c.facts.format)}
          </tbody>
          <tbody className="bs-costs">
            {sections.map((s) => {
              const sum = sumCell(s);
              const hasLines = (sub: string, label: string) =>
                details &&
                shown.some((c) => {
                  const cell = c.cells[s.category];
                  const first = !s.subs.length || s.subs[0].key === sub;
                  return Boolean((first && cell?.note) || (lineAction && cell?.lines[sub]?.length) || cell?.lines[sub]?.some((l, _, all) => l.amount !== 0 && (all.length > 1 || l.qty !== 1 || l.code || !saysTheSame(l.label, label))));
                });
              const name = <>{s.no}. {s.label}</>;
              if (!s.subs.length) {
                const can = hasLines("", s.label);
                const open = can && isOpen(s.category, depth === "lines");
                return (
                  <Fragment key={s.category}>
                    <tr className="bs-section" data-row={s.category}>
                      <th scope="row">{can ? <Toggle open={open} onClick={() => toggle(s.category)}>{name}</Toggle> : name}</th>
                      {baseCell(s.category)}
                      {shown.map((c, i) => <Fragment key={c.id}><td className="bs-a">{note(c, s.category)}</td>{sum(c, i)}</Fragment>)}
                    </tr>
                    {open && linesRow(s, "")}
                  </Fragment>
                );
              }
              const open = isOpen(s.category, depth !== "sections");
              return (
                <Fragment key={s.category}>
                  <tr className="bs-section" data-row={s.category}>
                    <th scope="row"><Toggle open={open} onClick={() => toggle(s.category)}>{name}</Toggle></th>
                    {baseCell(s.category)}
                      {shown.map((c, i) => <Fragment key={c.id}><td className="bs-a">{note(c, s.category)}</td>{sum(c, i)}</Fragment>)}
                  </tr>
                  {open && s.subs.filter((r) => !only || foundRows.has(`${s.category}:${r.key}`) || !s.subs.some((x) => foundRows.has(`${s.category}:${x.key}`))).map((r) => {
                    const key = `${s.category}:${r.key}`;
                    const can = hasLines(r.key, r.label);
                    const linesOpen = can && isOpen(key, depth === "lines");
                    const label = <>{r.key}) {r.label}</>;
                    return (
                      <Fragment key={key}>
                        <tr className="bs-row" data-row={key}>
                          <th scope="row">{can ? <Toggle open={linesOpen} onClick={() => toggle(key)}>{label}</Toggle> : <span className="bs-label">{label}</span>}</th>
                          {baseCell(key)}
                          {shown.map((c) => {
                            const cell = c.cells[s.category];
                            const broken = cell?.status === "quoted" && Object.keys(cell.lines).length > 0;
                            return (
                              <Fragment key={c.id}>
                                <td className={`bs-a${cell?.lines[r.key]?.some((l) => l.assumed) ? " assumed" : ""}${flagged.has(`${c.id}|${key}`) ? " out" : ""}`}>
                                  {broken ? money(cell.subs[r.key] ?? 0, c) : cell?.status === "quoted" && cell.amount > 0 ? <span className="faint">–</span> : <span className="zero">0</span>}
                                  {under(c, key)}
                                </td>
                                <td className="bs-s">{note(c, key)}</td>
                              </Fragment>
                            );
                          })}
                        </tr>
                        {linesOpen && linesRow(s, r.key)}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
            {partial && plain("Sum of these rows", (c) => (c.scale === null ? <span className="faint">–</span> : <TableMoney amount={valueAt(c, sumKey) ?? 0} currency={currency} />), "bs-total", undefined, undefined, sumKey)}
            {!partial && (
              <>
                {plain("15. Production Costs", (c) => money(c.costs, c), "bs-total", undefined, undefined, "costs")}
                {plain("16. (Profit %) & Markup", (c) => money(c.markup, c), "bs-section", (c) => <span className={beside ? "bs-pct" : undefined}>{`${((c.markupPct ?? 0) * 100).toFixed(c.markup ? 1 : 0)} %`}</span>)}
                {anyContingency && plain("Contingency", (c) => money(c.contingency, c), "bs-section", undefined, undefined, "contingency")}
                {plain("17. Discount", (c) => (c.discount ? <>−{money(c.discount, c)}</> : <span className="zero">0</span>), "bs-section", undefined, undefined, "discount")}
              </>
            )}
            {plain("18. Total Production Costs", (c) => money(c.total, c), "bs-total strong", undefined, shown.map((c) => c.total), "total")}
            {!partial && plain("Weather Day (not included)", (c) => (c.weatherDay == null ? <span className="faint">Not quoted</span> : money(c.weatherDay, c)), "bs-aside")}
          </tbody>
          {extras.length > 0 && !partial && (
            <tbody>
              <tr className="bs-head"><th scope="row">Additional Costs</th><td colSpan={span} /></tr>
              {extras.map((e, i) => <Fragment key={i}>{plain(<span className="bs-label">{e.label}</span>, (c) => money(e.amounts[bidOf(c)] ?? 0, c), "bs-extra")}</Fragment>)}
              {plain("Sum Additional Costs", (c) => money(extraSum(c), c), "bs-total")}
            </tbody>
          )}
          {!partial && <tbody>
            {extras.length > 0 && plain(<>{sumLabel} (in {currency})</>, (c) => money(c.total + extraSum(c), c), "bs-total strong final", undefined, final, "final")}
            {budget != null &&
              plain(
                <>Against budget of {formatMoney(budget, currency)}</>,
                (c, i) => <span className={final[i] <= budget ? "good-text" : "bad-text"}>{final[i] <= budget ? <TableMoney amount={budget - final[i]} currency={currency} /> : <TableMoney amount={final[i] - budget} currency={currency} />} {final[i] <= budget ? "under" : "over"}</span>,
                "bs-aside",
              )}
            {secondYear && (
              <>
                <tr className="bs-head"><th scope="row">Optional Costs</th><td colSpan={span} /></tr>
                {plain(<span className="bs-label">2nd Year Buyouts / Usage Rights</span>, (c) => (c.secondYear == null ? <span className="faint">–</span> : money(c.secondYear, c)), "bs-extra")}
              </>
            )}
            {approve && (
              <tr className="bs-approve">
                <th scope="row">Approved:</th>
                {baseCell(null)}
                {shown.map((c) => <td key={c.id} colSpan={2}><span /></td>)}
              </tr>
            )}
            {comments.length > 0 && (
              <tr className="bs-comments">
                <th scope="row">Comments</th>
                {baseCell(null)}
                {shown.map((c) => <td key={c.id} colSpan={2}>{c.comments}</td>)}
              </tr>
            )}
          </tbody>}
        </table>
      </div>
      )}
    </div>
  );
}

// A cost that is missing is a question, not a saving.
const foundTone = (o: Outlier) => (o.kind === "missing" ? "gap" : o.abs > 0 ? "up" : "down");
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
const percent = (n: number) => `${(n * 100).toFixed(Math.abs(n) < 0.0995 ? 1 : 0)} %`;
const signed = (n: number, currency: string) => `${n > 0 ? "+" : "−"}${formatMoney(Math.round(Math.abs(n)), currency)}`;

function Chips({ title, label, all, on, onPick }: { title?: string; label?: string; all: { key: string; label: string }[]; on: (key: string) => boolean; onPick: (key: string) => void }) {
  return (
    <div className="bs-chips">
      {title && <span className="bs-chips-title">{title}</span>}
      <div className="wi-options" role="group" aria-label={label ?? title}>
        {all.map((x) => <button key={x.key} type="button" className="wi-pick" aria-pressed={on(x.key)} onClick={() => onPick(x.key)}>{x.label}</button>)}
      </div>
    </div>
  );
}

// One line that only repeats its row's name has nothing to open.
function saysTheSame(a: string, b: string): boolean {
  const n = (x: string) => x.toLowerCase().replace(/\band\b/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
  return n(a).startsWith(n(b)) || n(b).startsWith(n(a));
}

function Toggle({ open, onClick, children }: { open: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="bs-toggle" aria-expanded={open} onClick={onClick}>
      <ChevronRight size={13} aria-hidden="true" /> <span>{children}</span>
    </button>
  );
}
