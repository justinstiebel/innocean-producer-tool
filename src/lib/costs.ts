// Bid comparison, savings flags and the bottom line.
// Pure functions: no database, no React, so they are easy to test.

import type { BidLineRow, BidStatus, BidSubLine, BriefKind, CostCategory } from "./database.types";
import { SHEET_SECTIONS, lineAmount, splitSections } from "./sheet";

// In the order the work happens: the agency creative brief, then the production brief.
export const BRIEF_KINDS: BriefKind[] = ["creative_brief", "production_brief", "client_brief"];

export const BRIEF_KIND_LABELS: Record<BriefKind, string> = {
  client_brief: "Client brief",
  creative_brief: "Agency creative brief",
  production_brief: "Agency production brief",
};

export const BRIEF_KIND_HINTS: Record<BriefKind, string> = {
  client_brief: "What the client asked for, in their words. Account adds this.",
  creative_brief: "The idea and how it should feel. Comes first; creatives or producers upload it.",
  production_brief: "What we need made: films, lengths, shoot, delivery. Vendors bid on this.",
};

export const BID_STATUSES: BidStatus[] = ["invited", "received", "shortlisted", "awarded", "declined"];

export const BID_STATUS_LABELS: Record<BidStatus, string> = {
  invited: "Invited",
  received: "Received",
  shortlisted: "Shortlisted",
  awarded: "Awarded",
  declined: "Declined",
};

// Rows 1 to 14 of the triple bid sheet, in its order, then what comes on top.
export const COST_CATEGORIES: CostCategory[] = [...SHEET_SECTIONS.map((x) => x.category), "production_fee", "contingency"];

export const COST_CATEGORY_LABELS = {
  ...Object.fromEntries(SHEET_SECTIONS.map((x) => [x.category, x.label])),
  production_fee: "Profit & Markup",
  contingency: "Contingency",
} as Record<CostCategory, string>;

// Fee and contingency are charged on top of the direct costs.
export const ON_TOP: CostCategory[] = ["production_fee", "contingency"];
export const DIRECT_CATEGORIES = COST_CATEGORIES.filter((c) => !ON_TOP.includes(c));

// Points at which a line gets a flag. Facts to check, not verdicts.
export const THRESHOLDS = {
  aboveOthers: 0.25, // a category 25 % above the other bids' median
  productionFee: 0.15, // fee above 15 % of direct costs
  contingency: 0.1, // contingency above 10 % of direct costs
};

export type BidInput = {
  id: string;
  vendor: string;
  status: BidStatus;
  lines: Partial<Record<CostCategory, number>>;
  // Lines the vendor left out, or quoted in another document.
  notQuoted?: Partial<Record<CostCategory, "excluded" | "separate">>;
  // Discount off the bid's total, net.
  discount?: number | null;
};

// Builds a bid's lines and not-quoted lines from its rows.
export function bidLinesOf(all: { category: CostCategory; amount_net: number | string; line_status?: string | null; detail?: BidSubLine[] | null }[]): Pick<BidInput, "lines" | "notQuoted"> {
  const lines: Partial<Record<CostCategory, number>> = {};
  const notQuoted: Partial<Record<CostCategory, "excluded" | "separate">> = {};
  for (const r of splitSections(all.map((x) => ({ ...x, detail: x.detail ?? null })) as Pick<BidLineRow, "category" | "amount_net" | "detail" | "line_status">[])) {
    if (r.line_status === "excluded" || r.line_status === "separate") notQuoted[r.category] = r.line_status;
    else lines[r.category] = Number(r.amount_net);
  }
  return { lines, notQuoted };
}

export type FlagKind = "above_others" | "missing" | "fee_high" | "contingency_high" | "over_budget";

export type Flag = { kind: FlagKind; category?: CostCategory; text: string };

export type BidSummary = {
  id: string;
  vendor: string;
  status: BidStatus;
  direct: number;
  total: number;
  feePct: number | null;
  contingencyPct: number | null;
  // What this bid would save if each category came down to the lowest bid's figure.
  possibleSaving: number;
  flags: Flag[];
  lowestTotal: boolean;
};

export type Comparison = {
  bids: BidSummary[];
  // amount per category per bid id; null when the bid has no line for it
  matrix: { category: CostCategory; amounts: Record<string, number | null>; low: number | null; high: number | null }[];
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function pct(n: number): string {
  return `${Math.round(n * 100)} %`;
}

export function sumLines(lines: Partial<Record<CostCategory, number>>, categories = COST_CATEGORIES): number {
  return round2(categories.reduce((acc, c) => acc + (lines[c] ?? 0), 0));
}

export function compareBids(
  bids: BidInput[],
  opts: { budgetTarget?: number | null; formatMoney?: (n: number) => string } = {},
): Comparison {
  const money = opts.formatMoney ?? ((n: number) => n.toFixed(0));
  // Declined bids stay visible but do not set the benchmark.
  const live = bids.filter((b) => b.status !== "declined");

  const matrix = COST_CATEGORIES.map((category) => {
    const amounts: Record<string, number | null> = {};
    for (const b of bids) amounts[b.id] = b.lines[category] ?? null;
    const liveValues = live.map((b) => b.lines[category]).filter((v): v is number => v != null && v > 0);
    return {
      category,
      amounts,
      low: liveValues.length ? Math.min(...liveValues) : null,
      high: liveValues.length ? Math.max(...liveValues) : null,
    };
  }).filter((row) => Object.values(row.amounts).some((v) => v != null));

  const totalOf = (b: BidInput) => round2(sumLines(b.lines) - (b.discount ?? 0));
  const totals = bids.map(totalOf);
  const liveTotals = bids.filter((b) => b.status !== "declined").map(totalOf).filter((t) => t > 0);
  const lowest = liveTotals.length ? Math.min(...liveTotals) : null;

  const summaries: BidSummary[] = bids.map((b, i) => {
    const direct = sumLines(b.lines, DIRECT_CATEGORIES);
    const total = totals[i];
    const flags: Flag[] = [];
    let possibleSaving = 0;

    for (const category of DIRECT_CATEGORIES) {
      const mine = b.lines[category] ?? 0;
      const others = live.filter((o) => o.id !== b.id).map((o) => o.lines[category] ?? 0).filter((v) => v > 0);
      if (!others.length) continue;
      const med = median(others)!;
      const why = b.notQuoted?.[category];
      if (mine === 0 && why === "separate") {
        flags.push({
          kind: "missing",
          category,
          text: `${COST_CATEGORY_LABELS[category]}: quoted separately, so it is not in this total. Add it before comparing.`,
        });
        continue;
      }
      if (mine === 0 && why === "excluded") {
        flags.push({
          kind: "missing",
          category,
          text: `${COST_CATEGORY_LABELS[category]}: excluded by the vendor, the other bids include it. Ask for a price.`,
        });
        continue;
      }
      if (mine === 0) {
        flags.push({
          kind: "missing",
          category,
          text: `${COST_CATEGORY_LABELS[category]}: nothing listed, the other bids include it. Check whether it's covered elsewhere.`,
        });
        continue;
      }
      if (mine > med * (1 + THRESHOLDS.aboveOthers)) {
        flags.push({
          kind: "above_others",
          category,
          text: `${COST_CATEGORY_LABELS[category]}: ${pct(mine / med - 1)} above the other bids (${money(mine)} against ${money(med)}).`,
        });
      }
      const low = Math.min(...others, mine);
      possibleSaving += mine - low;
    }

    const fee = b.lines.production_fee ?? 0;
    const contingency = b.lines.contingency ?? 0;
    const feePct = direct > 0 ? fee / direct : null;
    const contingencyPct = direct > 0 ? contingency / direct : null;
    if (feePct != null && feePct > THRESHOLDS.productionFee) {
      flags.push({ kind: "fee_high", category: "production_fee", text: `Profit and markup is ${pct(feePct)} of direct costs.` });
    }
    if (contingencyPct != null && contingencyPct > THRESHOLDS.contingency) {
      flags.push({ kind: "contingency_high", category: "contingency", text: `Contingency is ${pct(contingencyPct)} of direct costs.` });
    }
    if (opts.budgetTarget && total > opts.budgetTarget) {
      flags.push({ kind: "over_budget", text: `${money(total - opts.budgetTarget)} over the budget target.` });
    }

    return {
      id: b.id,
      vendor: b.vendor,
      status: b.status,
      direct,
      total,
      feePct,
      contingencyPct,
      possibleSaving: round2(possibleSaving),
      flags,
      lowestTotal: b.status !== "declined" && lowest != null && total === lowest,
    };
  });

  return { bids: summaries, matrix };
}

export type BottomLine = {
  productionLabel: string;
  production: number;
  agency: number;
  total: number;
  budgetTarget: number | null;
  difference: number | null; // positive = under budget
};

// The awarded bid if there is one, otherwise the lowest live bid as a working figure.
export function bottomLine(
  summaries: BidSummary[],
  agencyCosts: (number | { amount_net: number; bid_id?: string | null })[],
  budgetTarget: number | null,
): BottomLine | null {
  const awarded = summaries.find((s) => s.status === "awarded");
  const basis = awarded ?? summaries.find((s) => s.lowestTotal);
  // A vendor's own lines (their buyouts) count only when that vendor is the basis.
  const agency = round2(
    agencyCosts.reduce<number>((a, c) => (typeof c === "number" ? a + c : !c.bid_id || c.bid_id === basis?.id ? a + Number(c.amount_net) : a), 0),
  );
  if (!basis && agency === 0) return null;
  const production = basis?.total ?? 0;
  const total = round2(production + agency);
  return {
    productionLabel: basis ? `${basis.vendor}${awarded ? " (awarded)" : " (lowest bid so far)"}` : "No bid yet",
    production,
    agency,
    total,
    budgetTarget,
    difference: budgetTarget != null ? round2(budgetTarget - total) : null,
  };
}

// The lines of a section once a follow-up is added to it. A side that only has
// a section total comes in as one line, so the lines still add up.
type WithDetail = { amount_net: number; detail?: BidSubLine[] | null };
function joinDetail(a: WithDetail, b: WithDetail): BidSubLine[] | null | undefined {
  if (a.detail === undefined && b.detail === undefined) return undefined;
  if (!a.detail?.length && !b.detail?.length) return null;
  const lines = (x: WithDetail) => (x.detail?.length ? x.detail : Number(x.amount_net) > 0 ? [{ label: "Not broken down", qty: 1, rate: Number(x.amount_net) }] : []);
  return [...lines(a), ...lines(b)].filter((d) => lineAmount(d) !== 0);
}

// Follow-up bids add to the main bid they follow. For totals, fold their
// lines into the main bid's lines (declined follow-ups don't count) and drop
// them from the list so they never compete as an option of their own.
export function foldFollowUps<B extends { id: string; kind?: string | null; follows_bid_id?: string | null; status: string }, L extends { bid_id: string; category: CostCategory; amount_net: number }>(
  bids: B[],
  lines: L[],
): { bids: B[]; lines: L[] } {
  const parentOf = new Map<string, string>();
  for (const b of bids) if (b.kind === "follow_up" && b.follows_bid_id && b.status !== "declined") parentOf.set(b.id, b.follows_bid_id);
  const merged = new Map<string, L>();
  for (const l of lines) {
    const bidId = parentOf.get(l.bid_id) ?? l.bid_id;
    const key = `${bidId}:${l.category}`;
    const prev = merged.get(key);
    const amount = Number(prev?.amount_net ?? 0) + Number(l.amount_net);
    // A line priced anywhere counts as quoted.
    const status = amount > 0 ? "quoted" : ((l as { line_status?: string }).line_status ?? (prev as { line_status?: string } | undefined)?.line_status);
    const detail = prev ? joinDetail(prev, l) : undefined;
    merged.set(key, { ...l, bid_id: bidId, amount_net: amount, ...(status ? { line_status: status } : {}), ...(detail !== undefined ? { detail } : {}) });
  }
  return { bids: bids.filter((b) => b.kind !== "follow_up"), lines: [...merged.values()] };
}
