// Reading the triple bid sheet: what each figure is compared to, how far it is
// off, and which ones stand out. Works on whatever columns are in view.
// Pure functions: no database, no React.

import { SHEET_SECTIONS, type SheetColumn } from "./sheet";
import type { CostCategory } from "./database.types";

/** A row of the sheet: "crew", "crew:d", or one of the worked-out rows. */
export type RowKey = string;
export type Baseline =
  | { kind: "none" }
  | { kind: "average" }
  | { kind: "lowest" }
  | { kind: "budget"; amount: number }
  | { kind: "previous" }
  | { kind: "bid"; id: string };

export type ExtraSum = (c: SheetColumn) => number;
const NO_EXTRAS: ExtraSum = () => 0;
const cents = (n: number) => Math.round(n * 100) / 100;

/** The bid a column belongs to; an earlier version is still the same bid. */
export const bidOf = (c: SheetColumn) => c.of ?? c.id;

/** The figure in one row, or null when this bid doesn't give one. */
export function valueAt(c: SheetColumn, key: RowKey, extras: ExtraSum = NO_EXTRAS): number | null {
  if (c.scale === null) return null;
  const v = raw(c, key, extras);
  return v == null ? null : cents(v * (c.scale ?? 1));
}

function raw(c: SheetColumn, key: RowKey, extras: ExtraSum): number | null {
  switch (key) {
    case "costs": return c.costs;
    case "markup": return c.markup;
    case "contingency": return c.contingency;
    case "discount": return c.discount;
    case "total": return c.total;
    case "extras": return extras(c);
    case "final": return c.total + extras(c);
  }
  // Several sections added up: "sum:crew,travel".
  if (key.startsWith("sum:")) return cents(key.slice(4).split(",").reduce((n, k) => n + (raw(c, k, extras) ?? 0), 0));
  const [category, sub] = key.split(":") as [CostCategory, string | undefined];
  const cell = c.cells[category];
  if (!cell) return 0;
  if (cell.status !== "quoted") return null;
  if (!sub) return cell.amount;
  // Only a section total: the lettered rows are unknown, not zero.
  if (!Object.keys(cell.lines).length) return cell.amount > 0 ? null : 0;
  return cell.subs[sub] ?? 0;
}

/** Share of the bid's total production costs (row 18). */
export function shareAt(c: SheetColumn, key: RowKey): number | null {
  const v = raw(c, key, NO_EXTRAS);
  return v == null || c.total <= 0 ? null : v / c.total;
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const counted = (shown: SheetColumn[]) => shown.filter((c) => !c.declined);

/**
 * What a figure is held against. The budget is one sum for the whole job: per
 * row it is split by the average shares of the bids in view, so every row of
 * it except the totals is an assumption.
 */
export function baseFor(base: Baseline, key: RowKey, c: SheetColumn, shown: SheetColumn[], all: SheetColumn[], extras: ExtraSum = NO_EXTRAS): number | null {
  switch (base.kind) {
    case "none":
      return null;
    case "previous": {
      const before = c.earlier?.[0];
      return before ? valueAt(before, key, extras) : null;
    }
    case "bid": {
      const other = all.find((x) => x.id === base.id);
      return !other || other.id === c.id ? null : valueAt(other, key, extras);
    }
    case "budget": {
      if (key === "final") return base.amount;
      if (key === "extras") return null;
      const shares = counted(shown).map((x) => shareAt(x, key)).filter((x): x is number => x != null);
      return shares.length ? cents(mean(shares) * Math.max(0, base.amount - extras(c))) : null;
    }
    default: {
      const v = counted(shown).map((x) => valueAt(x, key, extras)).filter((x): x is number => x != null && x > 0);
      if (v.length < 2) return null;
      return cents(base.kind === "average" ? mean(v) : Math.min(...v));
    }
  }
}

/** The baseline as a column of its own, where there is one for all bids. */
export function baseColumn(base: Baseline, key: RowKey, shown: SheetColumn[], extras: ExtraSum = NO_EXTRAS): number | null {
  if (base.kind !== "average" && base.kind !== "lowest" && base.kind !== "budget") return null;
  const v = counted(shown).map((c) => baseFor(base, key, c, shown, shown, extras)).filter((x): x is number => x != null);
  return v.length ? cents(mean(v)) : null;
}

/** pct is null when there was nothing before to measure against. */
export type Difference = { abs: number; pct: number | null };
export function difference(value: number | null, base: number | null): Difference | null {
  if (value == null || base == null) return null;
  const abs = cents(value - base);
  return { abs, pct: base > 0 ? abs / base : abs === 0 ? 0 : null };
}

export type Outlier = {
  key: RowKey;
  category: CostCategory;
  no: string; // "3d"
  label: string;
  id: string; // column
  vendor: string;
  // "missing": the others have this cost and this bid doesn't. "only": just this bid has it.
  kind: "high" | "low" | "missing" | "only";
  value: number;
  base: number;
  abs: number;
  pct: number | null;
};

/** Differences below this share of an average bid are noise, whatever their percentage. */
const FLOOR = 0.005;

/**
 * The figures that stand out by at least `threshold`, biggest sums first.
 * Without a baseline each figure is held against the
 * middle bid, not the average: one far-off bid would pull an average along and
 * make the normal ones look odd. Between two bids it is the other one.
 */
export function outliers(shown: SheetColumn[], all: SheetColumn[], base: Baseline, threshold: number, opts: { extras?: ExtraSum; categories?: CostCategory[] } = {}): Outlier[] {
  const cols = counted(shown).filter((c) => c.scale !== null);
  if (!cols.length) return [];
  const extras = opts.extras ?? NO_EXTRAS;
  const floor = FLOOR * mean(cols.map((c) => c.total * (c.scale ?? 1)));
  const peers = base.kind === "none";
  const out: Outlier[] = [];
  for (const s of SHEET_SECTIONS) {
    if (opts.categories?.length && !opts.categories.includes(s.category)) continue;
    // Lettered rows where every bid gives them, else the section's sum.
    const against = base.kind === "bid" ? [...cols, ...all.filter((c) => c.id === base.id)] : base.kind === "previous" ? cols.flatMap((c) => [c, ...(c.earlier?.slice(0, 1) ?? [])]) : cols;
    const lettered = s.subs.length > 0 && against.every((c) => s.subs.every((r) => valueAt(c, `${s.category}:${r.key}`) != null || c.cells[s.category]?.status !== "quoted"));
    const rows = lettered ? s.subs.map((r) => ({ key: `${s.category}:${r.key}`, no: `${s.no}${r.key}`, label: r.label })) : [{ key: s.category as string, no: `${s.no}`, label: s.label }];
    for (const row of rows) {
      for (const c of cols) {
        const cell = c.cells[s.category];
        const value = valueAt(c, row.key) ?? (cell && cell.status !== "quoted" ? 0 : null);
        if (value == null) continue;
        let ref: number | null;
        if (peers) {
          // One figure per bid: this column for its own, the first in view for the others.
          const seen = new Set([bidOf(c)]);
          const others = cols.filter((x) => !seen.has(bidOf(x)) && seen.add(bidOf(x)));
          const rest = others.map((x) => valueAt(x, row.key)).filter((x): x is number => x != null);
          if (!rest.length) continue;
          const real = rest.filter((x) => x > 0);
          if (value === 0) ref = real.length * 2 > rest.length ? median(real) : 0;
          else ref = real.length ? median(real.length > 1 ? [...real, value] : real) : 0;
          // Between two bids one is simply the other's mirror: name the dearer.
          if (new Set(cols.map(bidOf)).size === 2 && value > 0 && value < ref) continue;
        } else {
          ref = baseFor(base, row.key, c, shown, all, extras);
        }
        if (ref == null) continue;
        const d = difference(value, ref)!;
        if (Math.abs(d.abs) < floor || (d.pct != null && Math.abs(d.pct) < threshold)) continue;
        out.push({
          key: row.key,
          category: s.category,
          no: row.no,
          label: row.label,
          id: c.id,
          vendor: c.vendor,
          kind: value === 0 ? "missing" : ref === 0 ? "only" : d.abs > 0 ? "high" : "low",
          value,
          base: ref,
          ...d,
        });
      }
    }
  }
  return out.sort((a, b) => Math.abs(b.abs) - Math.abs(a.abs));
}

export type SheetFilter = { hidden: string[]; cities: string[]; versions: string[] };

/** The bids in view: not switched off, in a picked city, plus the picked earlier versions beside their bid. */
export function inView(cols: SheetColumn[], f: SheetFilter): SheetColumn[] {
  return cols
    .filter((c) => !f.hidden.includes(c.id) && (!f.cities.length || (c.city != null && f.cities.includes(c.city))))
    .flatMap((c) => [c, ...(c.earlier ?? []).filter((e) => f.versions.includes(e.id))]);
}

export const citiesOf = (cols: SheetColumn[]) => [...new Set(cols.map((c) => c.city).filter((c): c is string => Boolean(c)))];

/** Earlier versions, newest first, ready to stand beside the current one. */
export function withEarlier(current: SheetColumn, earlier: SheetColumn[]): SheetColumn {
  const list = [...earlier].sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
  return {
    ...current,
    earlier: list.map((e, i) => ({ ...e, id: `${current.id}:v${e.version}`, of: current.id, href: undefined, tag: `Version ${e.version}`, earlier: list.slice(i + 1) })),
  };
}
