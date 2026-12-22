"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TableMoney } from "@/components/Money";
import { formatMoney } from "@/lib/domain";
import { SHEET_SECTIONS, type SheetColumn, type SheetLine, type SheetSection } from "@/lib/sheet";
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
}) {
  const [depth, setDepth] = useState<Depth>(start);
  const [toggled, setToggled] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const shown = cols.filter((c) => !hidden.includes(c.id));
  const span = shown.length * 2;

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
  const extraSum = (c: SheetColumn) => extras.reduce((a, e) => a + (e.amounts[c.id] ?? 0), 0);
  const final = shown.map((c) => c.total + extraSum(c));
  const anyContingency = shown.some((c) => c.contingency > 0);
  const secondYear = shown.some((c) => c.secondYear != null);
  const comments = shown.filter((c) => c.comments);

  const fact = (label: string, value: (c: SheetColumn) => React.ReactNode) => (
    <tr className="bs-fact">
      <th scope="row">{label}</th>
      {shown.map((c) => <td key={c.id} colSpan={2}>{value(c) || <span className="faint">–</span>}</td>)}
    </tr>
  );
  // A row with one figure per vendor, in the sum column.
  const plain = (label: React.ReactNode, value: (c: SheetColumn, i: number) => React.ReactNode, cls = "", left?: (c: SheetColumn) => React.ReactNode, tones?: number[]) => (
    <tr className={cls || undefined}>
      <th scope="row">{label}</th>
      {shown.map((c, i) => (
        <Fragment key={c.id}>
          <td className="bs-a">{left?.(c)}</td>
          <td className={`bs-s${tones ? tone(tones, i) : ""}`}>{value(c, i)}</td>
        </Fragment>
      ))}
    </tr>
  );

  const linesRow = (section: SheetSection, sub: string) => (
    <tr className="bs-lines" key={`${section.category}${sub}-lines`}>
      <th scope="row"><span className="sr-only">Lines in {section.label}</span></th>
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
      const cls = `bs-s${tone(values, i)}${cell?.assumed ? " assumed" : ""}`;
      if (cell?.status === "excluded") return <td className={`${cls} none`}>Not included</td>;
      if (cell?.status === "separate") return <td className={`${cls} none`}>Separate</td>;
      return <td className={cls}>{cell ? money(cell.amount, c) : <span className="zero">0</span>}</td>;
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
        {cols.length > 2 && (
          <div className="wi-options" role="group" aria-label="Bids shown">
            {cols.map((c) => {
              const on = !hidden.includes(c.id);
              return (
                <button key={c.id} type="button" className="wi-pick" aria-pressed={on} disabled={on && shown.length === 1} onClick={() => setHidden((h) => (on ? [...h, c.id] : h.filter((x) => x !== c.id)))}>
                  {c.vendor}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="table-wrap bs-wrap">
        <table className="bs-table" style={{ "--vendors": shown.length } as React.CSSProperties}>
          <thead>
            <tr>
              <th scope="col">Production Company</th>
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
            {SHEET_SECTIONS.map((s) => {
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
                    <tr className="bs-section">
                      <th scope="row">{can ? <Toggle open={open} onClick={() => toggle(s.category)}>{name}</Toggle> : name}</th>
                      {shown.map((c, i) => <Fragment key={c.id}><td className="bs-a" />{sum(c, i)}</Fragment>)}
                    </tr>
                    {open && linesRow(s, "")}
                  </Fragment>
                );
              }
              const open = isOpen(s.category, depth !== "sections");
              return (
                <Fragment key={s.category}>
                  <tr className="bs-section">
                    <th scope="row"><Toggle open={open} onClick={() => toggle(s.category)}>{name}</Toggle></th>
                    {shown.map((c, i) => <Fragment key={c.id}><td className="bs-a" />{sum(c, i)}</Fragment>)}
                  </tr>
                  {open && s.subs.map((r) => {
                    const key = `${s.category}:${r.key}`;
                    const can = hasLines(r.key, r.label);
                    const linesOpen = can && isOpen(key, depth === "lines");
                    const label = <>{r.key}) {r.label}</>;
                    return (
                      <Fragment key={key}>
                        <tr className="bs-row">
                          <th scope="row">{can ? <Toggle open={linesOpen} onClick={() => toggle(key)}>{label}</Toggle> : <span className="bs-label">{label}</span>}</th>
                          {shown.map((c) => {
                            const cell = c.cells[s.category];
                            const broken = cell?.status === "quoted" && Object.keys(cell.lines).length > 0;
                            return (
                              <Fragment key={c.id}>
                                <td className={`bs-a${cell?.lines[r.key]?.some((l) => l.assumed) ? " assumed" : ""}`}>
                                  {broken ? money(cell.subs[r.key] ?? 0, c) : cell?.status === "quoted" && cell.amount > 0 ? <span className="faint">–</span> : <span className="zero">0</span>}
                                </td>
                                <td className="bs-s" />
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
            {plain("15. Production Costs", (c) => money(c.costs, c), "bs-total")}
            {plain("16. (Profit %) & Markup", (c) => money(c.markup, c), "bs-section", (c) => `${((c.markupPct ?? 0) * 100).toFixed(c.markup ? 1 : 0)} %`)}
            {anyContingency && plain("Contingency", (c) => money(c.contingency, c), "bs-section")}
            {plain("17. Discount", (c) => (c.discount ? <>−{money(c.discount, c)}</> : <span className="zero">0</span>), "bs-section")}
            {plain("18. Total Production Costs", (c) => money(c.total, c), "bs-total strong", undefined, shown.map((c) => c.total))}
            {plain("Weather Day (not included)", (c) => (c.weatherDay == null ? <span className="faint">Not quoted</span> : money(c.weatherDay, c)), "bs-aside")}
          </tbody>
          {extras.length > 0 && (
            <tbody>
              <tr className="bs-head"><th scope="row">Additional Costs</th><td colSpan={span} /></tr>
              {extras.map((e, i) => <Fragment key={i}>{plain(<span className="bs-label">{e.label}</span>, (c) => money(e.amounts[c.id] ?? 0, c), "bs-extra")}</Fragment>)}
              {plain("Sum Additional Costs", (c) => money(extraSum(c), c), "bs-total")}
            </tbody>
          )}
          <tbody>
            {extras.length > 0 && plain(<>{sumLabel} (in {currency})</>, (c) => money(c.total + extraSum(c), c), "bs-total strong final", undefined, final)}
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
                {shown.map((c) => <td key={c.id} colSpan={2}><span /></td>)}
              </tr>
            )}
            {comments.length > 0 && (
              <tr className="bs-comments">
                <th scope="row">Comments</th>
                {shown.map((c) => <td key={c.id} colSpan={2}>{c.comments}</td>)}
              </tr>
            )}
          </tbody>
        </table>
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
