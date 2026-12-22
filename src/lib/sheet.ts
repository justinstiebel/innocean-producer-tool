// The triple bid sheet: the 18 rows every bid is shown and compared in.
// Rows 1 to 14 are cost sections, 15 to 18 are worked out from them.
// Pure functions: no database, no React.

import type { AgencyCostRow, BidLineRow, BidLineStatus, BidRow, BidSubLine, CostCategory } from "./database.types";

export type SheetSection = { no: number; category: CostCategory; label: string; subs: { key: string; label: string }[] };

const subs = (...labels: string[]) => labels.map((label, i) => ({ key: String.fromCharCode(97 + i), label }));

export const SHEET_SECTIONS: SheetSection[] = [
  { no: 1, category: "pre_production", label: "Pre-Production", subs: subs("Recce", "Casting", "PPM", "Miscellaneous") },
  { no: 2, category: "talent", label: "Cast", subs: subs("Actors + Extras", "Buyout: Actors + Extras", "Miscellaneous", "Voice Artists") },
  { no: 3, category: "crew", label: "Salaries", subs: subs("Director", "Production", "Director's Crew", "Camera Crew", "Sound Crew", "Electricians + Grips", "Make-Up", "Miscellaneous") },
  { no: 4, category: "equipment", label: "Equipment", subs: subs("Camera", "Grip", "Lighting", "Sound", "Miscellaneous + Heli", "Transports") },
  { no: 5, category: "art_wardrobe", label: "Art Department", subs: subs("Personnel", "Material Costs") },
  { no: 6, category: "studio", label: "Studio Costs", subs: subs("Personnel", "Studio", "Material Costs") },
  { no: 7, category: "studio_location", label: "Location", subs: subs("Personnel", "Location", "Material Costs") },
  { no: 8, category: "stock", label: "Hard Drives, Stock, Processing", subs: [] },
  { no: 9, category: "animation", label: "Animation", subs: [] },
  {
    no: 10,
    category: "post_production",
    label: "Postproduction",
    subs: subs("Personnel", "Conceptual Work", "Grading + Colour Correction", "Offline Edit", "Motion Graphics 2D", "3D Animation", "Online Compositing", "Usage Rights", "Animation / Other", "Recording + Dubbing", "Film Finishing"),
  },
  { no: 11, category: "insurance", label: "Insurance", subs: [] },
  { no: 12, category: "other", label: "Sundries", subs: [] },
  { no: 13, category: "music_sound", label: "Music", subs: [] },
  { no: 14, category: "travel", label: "Travel", subs: subs("Actors", "Crew") },
];

const SECTION = new Map(SHEET_SECTIONS.map((s) => [s.category, s]));
export const sheetSection = (category: CostCategory) => SECTION.get(category) ?? null;

// Which lettered row a line belongs to, from its name, when the line doesn't
// say so itself. First match wins; what matches nothing is "Miscellaneous".
const GUESS: Partial<Record<CostCategory, { rules: [RegExp, string][]; rest: string }>> = {
  pre_production: { rules: [[/casting/i, "b"], [/\bppm\b|pre-?production meeting/i, "c"], [/recce|scout|location/i, "a"]], rest: "d" },
  talent: {
    rules: [[/buy-?outs?|usage|rights/i, "b"], [/voice|sprecher|\bvo\b/i, "d"], [/misc|precision|driver|coach|\bai\b/i, "c"]],
    rest: "a",
  },
  crew: {
    rules: [
      [/director'?s crew|assistant director|\b[123](st|nd|rd) ad\b|script|continuity/i, "c"],
      [/\bdop\b|director of photography|camera|focus|operator|\bdit\b|steadicam|kamera|clapper|video assist/i, "d"],
      [/sound|boom|\bton\b/i, "e"],
      [/electric|grip|gaffer|best boy|spark|licht/i, "f"],
      [/make-?up|hair|mua|maske/i, "g"],
      [/^(co-?)?director\b|regie/i, "a"],
      [/produc|production|runner|\bpa\b|location manager|coordinator|assistant|chaperone/i, "b"],
    ],
    rest: "h",
  },
  equipment: {
    rules: [
      [/transport|truck|\bvans?\b|vehicle/i, "f"],
      [/misc|heli|drone/i, "e"],
      [/light|licht|generator/i, "c"],
      [/sound|audio/i, "d"],
      [/grip|dolly|crane|rig\b|low ?loader/i, "b"],
      [/camera|lens|optic|kamera|monitor|dit/i, "a"],
    ],
    rest: "e",
  },
  art_wardrobe: { rules: [[/material|props?\b|wardrobe|costume|set build|dressing|rental/i, "b"], [/personnel|crew|designer|stylist|master|assistant|team|artist/i, "a"]], rest: "b" },
  studio: { rules: [[/personnel|crew/i, "a"], [/material|catering|build/i, "c"]], rest: "b" },
  studio_location: { rules: [[/personnel|crew|security|marshal/i, "a"], [/material|catering|vehicle|cars?\b|parking|unit/i, "c"]], rest: "b" },
  post_production: {
    rules: [
      [/personnel|supervis|producer/i, "a"],
      [/concept/i, "b"],
      [/grad|colou?r/i, "c"],
      [/offline|\bedit/i, "d"],
      [/motion|2d/i, "e"],
      [/3d|cgi/i, "f"],
      [/online|composit|vfx|retouch|clean-?up/i, "g"],
      [/usage|rights|stock/i, "h"],
      [/record|dub|sound|mix|audio/i, "j"],
      [/finish|master|deliver/i, "k"],
    ],
    rest: "i",
  },
  travel: { rules: [[/actor|cast|talent|extras/i, "a"]], rest: "b" },
};

export function subOf(category: CostCategory, line: Pick<BidSubLine, "label" | "sub">): string | null {
  const section = SECTION.get(category);
  if (!section?.subs.length) return null;
  if (line.sub && section.subs.some((s) => s.key === line.sub)) return line.sub;
  const guess = GUESS[category];
  return guess?.rules.find(([re]) => re.test(line.label))?.[1] ?? guess?.rest ?? null;
}

const cents = (n: number) => Math.round(n * 100) / 100;
export const lineAmount = (d: Pick<BidSubLine, "qty" | "rate">) => cents(d.qty * d.rate);
const sum = (v: number[]) => cents(v.reduce((a, b) => a + b, 0));

// Bids entered before the sheet had its own rows for Studio, Stock and
// Animation keep those lines under Location and Sundries. They are moved to
// their own rows when read; nothing stored changes.
type Splittable = Pick<BidLineRow, "category" | "amount_net" | "detail" | "line_status"> & { bid_id?: string };

export function splitSections<L extends Splittable>(rows: L[]): L[] {
  const has = new Set(rows.map((r) => `${r.bid_id ?? ""}:${r.category}`));
  const out: L[] = [];
  for (const row of rows) {
    const rules: [RegExp, CostCategory][] =
      row.category === "studio_location" ? [[/^studio\b/i, "studio"]] : row.category === "other" ? [[/^(stock|hard ?drives?|data|processing)\b/i, "stock"], [/^animation\b/i, "animation"]] : [];
    const open = rules.filter(([, to]) => !has.has(`${row.bid_id ?? ""}:${to}`));
    if (!open.length || !row.detail?.length || (row.line_status ?? "quoted") !== "quoted") {
      out.push(row);
      continue;
    }
    const strip = (d: BidSubLine) => ({ ...d, label: d.label.replace(/^(studio|location|animation)\s*:\s*/i, "") });
    let rest = row.detail;
    let left = Number(row.amount_net);
    for (const [re, to] of open) {
      const moved = rest.filter((d) => re.test(d.label));
      if (!moved.length) continue;
      const amount = sum(moved.map(lineAmount));
      rest = rest.filter((d) => !re.test(d.label));
      left = cents(left - amount);
      out.push({ ...row, category: to, amount_net: amount, detail: moved.map(strip), note: null });
    }
    if (rest.length || left > 0) out.push({ ...row, amount_net: Math.max(0, left), detail: rest.length ? rest.map(strip) : null });
  }
  return out;
}

export type SheetLine = {
  label: string;
  qty: number;
  rate: number;
  amount: number;
  code?: string;
  // What if: which line this is, where its figure comes from, whether it is assumed.
  key?: string;
  note?: string | null;
  assumed?: boolean;
};
export type SheetCell = {
  amount: number;
  status: BidLineStatus;
  note: string | null;
  // Amount per lettered row; empty when the bid only gives the section total.
  subs: Record<string, number>;
  // The bid's own lines per lettered row; "" for sections without letters.
  lines: Record<string, SheetLine[]>;
  assumed?: boolean;
};

export type SheetColumn = {
  id: string;
  vendor: string;
  href?: string;
  tag?: string;
  declined?: boolean;
  facts: { director: string | null; dop: string | null; days: string | null; location: string | null; format: string | null };
  cells: Partial<Record<CostCategory, SheetCell>>;
  costs: number; // 15
  markup: number; // 16
  markupPct: number | null;
  contingency: number;
  discount: number; // 17
  total: number; // 18
  weatherDay: number | null;
  secondYear: number | null;
  comments: string | null;
  // Figures per shoot day or hour instead of in full; null when the bid doesn't say how many days.
  scale?: number | null;
};

export type SheetRow = Pick<BidLineRow, "category" | "amount_net" | "note" | "line_status" | "detail">;

export function sheetCell(row: SheetRow): SheetCell {
  const subsOut: Record<string, number> = {};
  const lines: Record<string, SheetLine[]> = {};
  for (const d of row.detail ?? []) {
    const key = subOf(row.category, d) ?? "";
    const amount = lineAmount(d);
    (lines[key] ??= []).push({ label: d.label, qty: d.qty, rate: d.rate, amount, ...(d.code ? { code: d.code } : {}) });
    if (key) subsOut[key] = cents((subsOut[key] ?? 0) + amount);
  }
  const amount = Number(row.amount_net);
  return { amount, status: row.line_status ?? "quoted", note: row.note, subs: subsOut, lines };
}

export function sheetColumn(
  bid: Pick<BidRow, "id" | "vendor" | "director" | "shoot_days" | "shoot_city" | "shoot_country" | "discount_net" | "weather_day_net"> & Partial<Pick<BidRow, "dop" | "shoot_format" | "shoot_dates" | "second_year_net" | "status">>,
  rows: SheetRow[],
  extra: Pick<SheetColumn, "href" | "tag" | "comments"> = { comments: null },
): SheetColumn {
  const cells: Partial<Record<CostCategory, SheetCell>> = {};
  for (const r of splitSections(rows)) cells[r.category] = sheetCell(r);
  const quoted = (c: CostCategory) => (cells[c]?.status === "quoted" ? cells[c]!.amount : 0);
  const costs = sum(SHEET_SECTIONS.map((s) => quoted(s.category)));
  const markup = quoted("production_fee");
  const contingency = quoted("contingency");
  const discount = Number(bid.discount_net ?? 0);
  const place = bid.shoot_city ?? bid.shoot_country;
  return {
    id: bid.id,
    vendor: bid.vendor,
    ...extra,
    declined: bid.status === "declined",
    facts: {
      director: bid.director,
      dop: bid.dop ?? null,
      days: bid.shoot_days ? `${Number(bid.shoot_days)}x` : null,
      location: place ? `${place}${bid.shoot_dates ? ` (${bid.shoot_dates})` : ""}` : (bid.shoot_dates ?? null),
      format: bid.shoot_format ?? null,
    },
    cells,
    costs,
    markup,
    markupPct: costs > 0 ? markup / costs : null,
    contingency,
    discount,
    total: cents(costs + markup + contingency - discount),
    weatherDay: bid.weather_day_net == null ? null : Number(bid.weather_day_net),
    secondYear: bid.second_year_net == null ? null : Number(bid.second_year_net),
  };
}

// The agency's own costs as the sheet's "Additional costs". They are the same
// for every vendor. Fee and markup show as one row where the client looks on.
export function additionalCosts(costs: (Pick<AgencyCostRow, "label" | "amount_net" | "kind"> & { bid_id?: string | null })[], ids: string[], opts: { foldFee?: boolean } = {}): { label: string; amounts: Record<string, number> }[] {
  // A line counts for every bid unless it belongs to one vendor. Lines of the
  // same name for different vendors (each one's buyouts) share one row.
  const rows: { label: string; amounts: Record<string, number>; vendor: boolean }[] = [];
  const add = (label: string, amount: number, bidId: string | null | undefined) => {
    let row = bidId ? rows.find((r) => r.vendor && r.label === label && r.amounts[bidId] === 0) : undefined;
    if (!row) {
      row = { label, amounts: Object.fromEntries(ids.map((id) => [id, 0])), vendor: !!bidId };
      rows.push(row);
    }
    for (const id of ids) if (!bidId || id === bidId) row.amounts[id] += amount;
  };
  const shown = costs.filter((c) => !c.bid_id || ids.includes(c.bid_id));
  for (const c of shown) if (!opts.foldFee || c.kind === "cost") add(c.label, Number(c.amount_net), c.bid_id);
  if (opts.foldFee) {
    const fee: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    for (const c of shown) if (c.kind !== "cost") for (const id of ids) if (!c.bid_id || id === c.bid_id) fee[id] += Number(c.amount_net);
    if (ids.some((id) => fee[id])) rows.push({ label: "Agency fee and markup", amounts: fee, vendor: false });
  }
  return rows.map(({ label, amounts }) => ({ label, amounts }));
}

// What the agency's own lines add to one bid: the lines for every bid plus
// that vendor's own.
export function agencyFor<C extends Pick<AgencyCostRow, "amount_net"> & { bid_id?: string | null }>(costs: C[], bidId: string | null | undefined): number {
  return Math.round(costs.filter((c) => !c.bid_id || c.bid_id === bidId).reduce((a, c) => a + Number(c.amount_net), 0) * 100) / 100;
}

// The vendors in the order they came in, each one's second-city options after
// all the main bids, as on the sheet.
export function sheetOrder<B extends { vendor: string; created_at: string }>(bids: B[]): B[] {
  const option = (b: B) => Number(/(·|–|-|\()\s*(option|alternative)\b/i.test(b.vendor));
  return [...bids].sort((a, b) => option(a) - option(b) || a.created_at.localeCompare(b.created_at) || a.vendor.localeCompare(b.vendor));
}
