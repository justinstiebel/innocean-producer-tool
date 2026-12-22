// What if every bid shot in the same city, for the same number of days?
// Pure functions: nothing here reads or writes the job.
//
// Real figures come first: the company's own price for the city, then this
// job's bids from there, then past jobs shot there. Only what none of them
// covers is assumed, and every assumed line says so.

import type { BidLineStatus, BidSubLine, CostCategory } from "@/lib/database.types";
import { COST_CATEGORIES, DIRECT_CATEGORIES } from "@/lib/costs";
import { sheetSection, subOf } from "@/lib/sheet";

export type WhatIfBid = {
  id: string;
  vendor: string;
  director: string | null;
  city: string | null;
  days: number | null;
  discount: number;
  dop?: string | null;
  format?: string | null;
  weatherDay?: number | null;
  // Set on bids from other jobs. They only fill in for a city figure this
  // job's bids don't have; they are never compared with them.
  past?: { job: string; year: string };
  lines: { category: CostCategory; amount: number; status: BidLineStatus; detail: BidSubLine[] | null }[];
};

export type Scenario = {
  city: string | null; // null: everyone shoots where they bid
  days: number | null; // null: everyone shoots the days they bid
  fillGaps: boolean; // price what a bid leaves out at the other bids' middle figure
  // Lines the producer moved in or out of the shoot costs, by lineKey.
  overrides: Record<string, boolean>;
};

export const AS_BID: Scenario = { city: null, days: null, fillGaps: false, overrides: {} };

export type How = "as_bid" | "quoted" | "city" | "days" | "filled" | "no_match" | "share";

export type WhatIfLine = {
  key: string;
  category: CostCategory;
  label: string | null; // null: the whole section, no detail lines
  sub: string | null; // its lettered row on the triple bid sheet
  shoot: boolean;
  before: number;
  after: number;
  how: How;
  // Whose figure this is, when it isn't the bid's own.
  from: string[];
  // True when no real figure covers this line exactly.
  assumed: boolean;
};

export type WhatIfColumn = {
  id: string;
  company: string;
  director: string | null;
  bidCity: string | null;
  city: string | null;
  bidDays: number | null;
  days: number | null;
  // as_bid: untouched; quoted: this company priced that city itself; estimate: worked out here.
  basis: "as_bid" | "quoted" | "estimate";
  lines: WhatIfLine[];
  before: number;
  after: number;
  shootCosts: number;
  gaps: CostCategory[];
  assumed: number; // how much of the total rests on assumptions
};

// Sections that depend on where and how long the shoot is.
const SHOOT_SECTIONS: CostCategory[] = ["crew", "equipment", "studio", "studio_location", "art_wardrobe", "travel"];

// Crew lines that belong to the company, wherever it shoots.
const STAYS_WITH_COMPANY = /^(director|dop|director of photography|production|(executive |line )?producer|regie|regisseur|kamera \(dop\)|produktion)( fee)?$/i;

const cents = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function lineKey(category: CostCategory, label: string | null): string {
  return `${category}|${label ? norm(label) : ""}`;
}

export function isShootCost(category: CostCategory, label: string | null, overrides: Record<string, boolean> = {}): boolean {
  const set = overrides[lineKey(category, label)];
  if (set !== undefined) return set;
  if (!SHOOT_SECTIONS.includes(category)) return false;
  return !(label && STAYS_WITH_COMPANY.test(label.trim()));
}

// "Brightfold Films · option Lisbon" is Brightfold Films pricing a second city.
export function companyOf(vendor: string): string {
  return vendor.split(/\s+·\s+|\s+[–-]\s+(?=option|alternative)|\s+\((?=option|alternative)/i)[0].trim() || vendor;
}

const sameCity = (a: string | null, b: string | null) => a != null && b != null && norm(a) === norm(b);

type Cell = { category: CostCategory; label: string | null; sub: string | null; qty: number; amount: number };

// Budgets read from a vendor's PDF have hundreds of lines, each worded the
// vendor's own way. Then bids are matched by the sheet's lettered rows, which
// every budget shares, instead of line by line.
const fromPdf = (bids: WhatIfBid[]) => bids.some((b) => b.lines.some((l) => l.detail?.some((d) => d.code)));

function byRow(category: CostCategory, d: BidSubLine): BidSubLine {
  const sub = subOf(category, d);
  const section = sheetSection(category);
  return { ...d, ...(sub ? { sub } : {}), label: section?.subs.find((s) => s.key === sub)?.label ?? section?.label ?? d.label };
}

function cellsOf(bid: WhatIfBid, rowsOnly = false): Cell[] {
  const out: Cell[] = [];
  for (const c of COST_CATEGORIES) {
    const l = bid.lines.find((x) => x.category === c);
    if (!l || l.status !== "quoted") continue;
    const detail = (l.detail ?? []).filter((d) => d.qty * d.rate !== 0).map((d) => (rowsOnly ? byRow(c, d) : d));
    if (detail.length) {
      // Two lines with one name in a section count as one.
      const byName = new Map<string, Cell>();
      for (const d of detail) {
        const k = norm(d.label);
        const prev = byName.get(k);
        if (prev) {
          prev.qty = 1;
          prev.amount += d.qty * d.rate;
        } else byName.set(k, { category: c, label: d.label, sub: subOf(c, d), qty: d.qty, amount: d.qty * d.rate });
      }
      out.push(...byName.values());
    } else if (l.amount) out.push({ category: c, label: null, sub: null, qty: 1, amount: l.amount });
  }
  return out;
}

const totalOf = (cells: { amount: number }[], discount: number) => cents(cells.reduce((a, c) => a + c.amount, 0) - discount);

type Source = { bid: WhatIfBid; cells: Cell[] };
type Figure = { amount: number; from: string; exact: boolean };

export function sourceName(b: WhatIfBid): string {
  return b.past ? `${b.past.job}, ${companyOf(b.vendor)}, ${b.past.year}` : companyOf(b.vendor);
}

// What one bid priced in the chosen city says about one line. Exact means a
// real figure used as it stands; stretching it to other days is not.
function figureFrom({ bid, cells }: Source, cell: Cell, ownCells: Cell[], ownDays: number | null): Figure | null {
  const section = cells.filter((c) => c.category === cell.category);
  const theirs = section.find((c) => c.label != null && cell.label != null && norm(c.label) === norm(cell.label));
  const known = ownDays != null && bid.days != null && ownDays > 0 && bid.days > 0;
  const scale = known ? ownDays! / bid.days! : 1;
  const from = sourceName(bid);
  if (theirs) {
    // Both counted: this bid's own number of units at the city's rate.
    if (cell.qty !== 1 && theirs.qty !== 1) return { amount: (theirs.amount / theirs.qty) * cell.qty, from, exact: true };
    return { amount: theirs.amount * scale, from, exact: known && scale === 1 };
  }
  // Only a section total on this side: swap the section as a whole.
  if (cell.label == null && section.length) {
    return { amount: section.reduce((a, c) => a + c.amount, 0) * scale, from, exact: known && scale === 1 };
  }
  // Only a section total on their side: share it out over this bid's lines.
  if (cell.label != null && section.length === 1 && section[0].label == null) {
    const own = ownCells.filter((c) => c.category === cell.category).reduce((a, c) => a + c.amount, 0);
    if (own) return { amount: section[0].amount * scale * (cell.amount / own), from, exact: false };
  }
  return null;
}

// The chosen city's figure for a line: this job's bids first, past jobs only
// where those have nothing. Several figures are averaged.
function cityFigure(cell: Cell, here: Source[], past: Source[], ownCells: Cell[], ownDays: number | null): { amount: number; from: string[]; exact: boolean } | null {
  for (const sources of [here, past]) {
    const found = sources.map((x) => figureFrom(x, cell, ownCells, ownDays)).filter((f): f is Figure => f != null);
    const exact = found.filter((f) => f.exact);
    const use = exact.length ? exact : found;
    if (use.length) return { amount: mean(use.map((f) => f.amount)), from: [...new Set(use.map((f) => f.from))], exact: exact.length > 0 };
  }
  return null;
}

export function citiesIn(bids: WhatIfBid[]): { city: string; from: string[] }[] {
  const out: { city: string; from: string[] }[] = [];
  for (const b of bids) {
    if (!b.city || !cellsOf(b).length) continue;
    const hit = out.find((c) => sameCity(c.city, b.city));
    const company = b.past ? b.past.job : companyOf(b.vendor);
    if (!hit) out.push({ city: b.city, from: [company] });
    else if (!hit.from.includes(company)) hit.from.push(company);
  }
  return out;
}

export function whatIfBids(allBids: WhatIfBid[], s: Scenario, pastBids: WhatIfBid[] = []): WhatIfColumn[] {
  const bids = allBids.filter((b) => cellsOf(b).length);
  const rowsOnly = fromPdf([...bids, ...pastBids]);
  const priced = bids.map((bid) => ({ bid, cells: cellsOf(bid, rowsOnly) }));
  const pastPriced = pastBids.map((bid) => ({ bid, cells: cellsOf(bid, rowsOnly) }));
  const companies = [...new Set(bids.map((b) => companyOf(b.vendor)))];

  return companies.map((company) => {
    const own = priced.filter((p) => companyOf(p.bid.vendor) === company);
    // The bid itself, before any option it also priced.
    const main = own.find((p) => p.bid.vendor === company) ?? own[0];
    const quoted = s.city && !sameCity(main.bid.city, s.city) ? own.find((p) => sameCity(p.bid.city, s.city)) : undefined;
    const start = quoted ?? main;
    const move = Boolean(s.city) && !sameCity(start.bid.city, s.city);
    const inCity = (list: Source[]) => (move ? list.filter((p) => sameCity(p.bid.city, s.city)) : []);
    const here = inCity(priced);
    const past = inCity(pastPriced);
    const days = s.days ?? start.bid.days;
    const dayScale = s.days && start.bid.days ? s.days / start.bid.days : 1;

    const cells = start.cells;
    const before = new Map(main.cells.map((c) => [lineKey(c.category, c.label), c.amount]));
    const lines: WhatIfLine[] = [];
    for (const c of cells.filter((x) => DIRECT_CATEGORIES.includes(x.category))) {
      const key = lineKey(c.category, c.label);
      const shoot = isShootCost(c.category, c.label, s.overrides);
      let after = c.amount;
      let how: How = quoted ? "quoted" : "as_bid";
      let from: string[] = [];
      let assumed = false;
      if (shoot && move) {
        const figure = cityFigure(c, here, past, cells, start.bid.days);
        if (figure == null) {
          how = "no_match";
          assumed = true;
        } else {
          after = figure.amount;
          from = figure.from;
          assumed = !figure.exact;
          how = "city";
        }
      }
      if (shoot && dayScale !== 1) {
        after *= dayScale;
        assumed = true;
        if (how === "as_bid" || how === "quoted") how = "days";
      }
      lines.push({ key, category: c.category, label: c.label, sub: c.sub, shoot, before: before.get(key) ?? 0, after: cents(after), how, from, assumed });
    }
    // Lines only in the main bid, when the company's own quote for the city replaces it.
    if (quoted) {
      for (const c of main.cells) {
        const key = lineKey(c.category, c.label);
        if (DIRECT_CATEGORIES.includes(c.category) && !lines.some((l) => l.key === key))
          lines.push({ key, category: c.category, label: c.label, sub: c.sub, shoot: isShootCost(c.category, c.label, s.overrides), before: c.amount, after: 0, how: "quoted", from: [], assumed: false });
      }
    }

    // What this bid leaves out and at least one other company prices.
    const has = (p: { cells: Cell[] }, c: CostCategory) => p.cells.some((x) => x.category === c);
    const others = companies.filter((c) => c !== company).map((c) => priced.find((p) => p.bid.vendor === c) ?? priced.find((p) => companyOf(p.bid.vendor) === c)!);
    const gaps = DIRECT_CATEGORIES.filter((c) => !has(start, c) && others.some((o) => has(o, c)));
    if (s.fillGaps) {
      for (const c of gaps) {
        const figures = others.filter((o) => has(o, c)).map((o) => o.cells.filter((x) => x.category === c).reduce((a, x) => a + x.amount, 0));
        const key = lineKey(c, null);
        lines.push({ key, category: c, label: null, sub: null, shoot: isShootCost(c, null, s.overrides), before: 0, after: cents(median(figures)), how: "filled", from: others.filter((o) => has(o, c)).map((o) => companyOf(o.bid.vendor)), assumed: true });
      }
    }

    // Fee and contingency keep their share of the direct costs.
    const directStart = cells.filter((x) => DIRECT_CATEGORIES.includes(x.category)).reduce((a, x) => a + x.amount, 0);
    const directAfter = lines.reduce((a, l) => a + l.after, 0);
    for (const c of cells.filter((x) => !DIRECT_CATEGORIES.includes(x.category))) {
      const key = lineKey(c.category, c.label);
      const after = directStart ? cents(c.amount * (directAfter / directStart)) : c.amount;
      const same = after === cents(c.amount);
      lines.push({ key, category: c.category, label: c.label, sub: c.sub, shoot: false, before: before.get(key) ?? 0, after, how: same ? (quoted ? "quoted" : "as_bid") : "share", from: [], assumed: !same });
    }
    lines.sort((a, b) => COST_CATEGORIES.indexOf(a.category) - COST_CATEGORIES.indexOf(b.category));

    const estimated = lines.some((l) => l.how !== "as_bid" && l.how !== "quoted");
    return {
      id: main.bid.id,
      company,
      director: main.bid.director,
      bidCity: main.bid.city,
      city: s.city ?? main.bid.city,
      bidDays: main.bid.days,
      days,
      basis: estimated ? "estimate" : quoted ? "quoted" : "as_bid",
      lines,
      before: totalOf(main.cells, main.bid.discount),
      after: cents(lines.reduce((a, l) => a + l.after, 0) - start.bid.discount),
      shootCosts: cents(lines.filter((l) => l.shoot).reduce((a, l) => a + l.after, 0)),
      gaps,
      assumed: cents(lines.filter((l) => l.assumed).reduce((a, l) => a + l.after, 0)),
    };
  });
}

export type Unit = "total" | "day" | "hour";

// The lowest common denominator: a figure per shoot day, or per shoot hour.
export function perUnit(amount: number, unit: Unit, days: number | null, hours: number): number | null {
  if (unit === "total") return amount;
  if (!days) return null;
  return amount / days / (unit === "hour" ? hours : 1);
}

export const DEFAULT_HOURS = 10;
