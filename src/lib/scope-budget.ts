// Reads the lines out of a SCoPE budget PDF, the format production companies
// send. Works on the words and their positions on each page, so it is exact:
// no guessing, and every section is checked against the vendor's own summary.
// Pure functions: the PDF itself is opened in the browser.

import type { BidSubLine, CostCategory } from "./database.types";

export type PdfWord = { t: string; x: number; y: number; w: number };

export type ScopeSection = { category: CostCategory; amount: number; detail: BidSubLine[] };
export type ScopeBudget = {
  company: string | null;
  title: string | null;
  validUntil: string | null; // ISO date
  sections: ScopeSection[];
  markup: number;
  discount: number;
  total: number; // the vendor's own total on page 1, after any discount
  lineCount: number;
  // Rows whose lines don't add up to the vendor's summary; only the sum is kept.
  unread: string[];
};

// SCoPE numbers its sections 1 to 14; the triple bid sheet numbers them its
// own way, so they are matched by meaning.
const SECTIONS: Record<number, CostCategory> = {
  1: "pre_production",
  2: "talent",
  3: "crew",
  4: "equipment",
  5: "art_wardrobe",
  6: "studio",
  7: "studio_location",
  8: "stock",
  9: "post_production",
  10: "insurance",
  11: "other",
  12: "music_sound",
  13: "travel",
  14: "other", // making of, stills, social: no row of its own on the sheet
};

// SCoPE's line blocks (3.4xx is block 4 of section 3) that don't simply follow
// the lettered rows of its summary.
const BLOCKS: Record<number, Record<number, string>> = {
  2: { 1: "a", 2: "b", 3: "a", 4: "b", 5: "c", 6: "d" },
  4: { 1: "a", 2: "b", 3: "c", 4: "d", 5: "e", 6: "e", 7: "f" },
  6: { 1: "a", 2: "b", 3: "c", 4: "c", 5: "c" },
  7: { 1: "a", 2: "b", 3: "c", 4: "c", 5: "c" },
};
const letterOf = (section: number, block: number) => BLOCKS[section]?.[block] ?? String.fromCharCode(96 + block);

const cents = (n: number) => Math.round(n * 100) / 100;

// 2.436 is two thousand; 4,0 is four; 2.436,50 has cents.
export function germanNumber(s: string): number | null {
  const t = s.replace(/[\s€]/g, "");
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(t)) return null;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

type Row = PdfWord[];

function rowsOf(words: PdfWord[]): Row[] {
  const rows: { y: number; words: PdfWord[] }[] = [];
  for (const w of [...words].filter((x) => x.t.trim()).sort((a, b) => b.y - a.y)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - w.y) < 2.5) last.words.push(w);
    else rows.push({ y: w.y, words: [w] });
  }
  return rows.map((r) => r.words.sort((a, b) => a.x - b.x));
}

const textOf = (r: Row) => r.map((w) => w.t.trim()).join(" ");
const numbersIn = (r: Row) => r.map((w) => germanNumber(w.t.trim())).filter((n): n is number => n != null);

type Column = { name: string; x: number };

// The table head above each block, e.g. M/Q, P, T/D, W, €, OT €, TOTAL €, ∑ €.
function columnsOf(r: Row): Column[] | null {
  const heads = r.slice(1).filter((w) => /^(M\/Q|Mg|Roll|P|T\/D|W|X+|xx|€|OT €|TOTAL €|∑\s*€|%|VsSt)$/i.test(w.t.trim()));
  if (!heads.some((w) => /^(TOTAL €|∑\s*€)$/i.test(w.t.trim()))) return null;
  return heads.map((w) => ({ name: w.t.trim().replace(/\s+/g, " ").replace(/^∑ ?€$/, "SUM"), x: w.x }));
}

type Summary = { amounts: Map<string, number>; total: number | null; markup: number; discount: number };

function readSummary(rows: Row[]): Summary {
  const amounts = new Map<string, number>();
  let section = 0;
  let total: number | null = null;
  let markup = 0;
  let discount = 0;
  for (const r of rows) {
    const text = textOf(r);
    const head = /^(\d{1,2})\.\s+\D/.exec(text);
    if (head && Number(head[1]) <= 14) section = Number(head[1]);
    const nums = numbersIn(r);
    if (/PRODU[CK]TION\S*\s*(COSTS|KOSTEN)?.*(VAT|MWST|UST)/i.test(text)) {
      if (nums.length) total = nums[0];
      section = 0;
      continue;
    }
    if (/^(DISCOUNT|RABATT|NACHLASS)/i.test(text)) discount = Math.abs(nums[0] ?? 0);
    else if (/^MARK ?-?UP/i.test(text)) markup = nums[0] ?? 0;
    else if (/^(SUBTOTAL|ZWISCHENSUMME)/i.test(text)) {
      total ??= nums[0] ?? null;
      section = 0;
    } else if (section && nums.length) {
      const letter = /(?:^|\s|\D)([a-k])\)/.exec(text)?.[1];
      const key = `${section}${letter ?? ""}`;
      if (!amounts.has(key)) amounts.set(key, nums[0]);
    }
  }
  return { amounts, total, markup, discount };
}

type Line = { section: number; letter: string; code: string; label: string; qty: number; rate: number; amount: number };

function readLine(r: Row, columns: Column[]): Line | null {
  const first = /^(\d{1,2})\.(\d{3,4})\b\s*(.*)$/.exec(r[0].t.trim());
  if (!first) return null;
  const section = Number(first[1]);
  const block = Math.floor(Number(first[2]) / 100);
  const start = columns[0].x - 45;
  const labelWords = r.slice(1).filter((w) => w.x < start && germanNumber(w.t.trim()) == null && !/^(x|%|∑)$/i.test(w.t.trim()));
  const label = [first[3], ...labelWords.map((w) => w.t.trim())].join(" ").replace(/\s+/g, " ").trim();
  if (/^(sub-?total|zwischensumme)\b/i.test(label)) return null;

  // Every number belongs to the last column that starts left of its right edge.
  const values: { name: string; at: number; n: number }[] = [];
  r.forEach((w, i) => {
    if (i === 0 || labelWords.includes(w)) return;
    const n = germanNumber(w.t.trim());
    if (n == null || r[i + 1]?.t.trim() === "%") return;
    const right = w.x + w.w;
    let at = -1;
    columns.forEach((c, j) => { if (c.x <= right) at = j; });
    if (at >= 0) values.push({ name: columns[at].name, at, n });
  });
  const lastTotal = columns.length - 1;
  const amount = values.find((v) => v.at === lastTotal)?.n;
  if (!amount) return null;

  // How many at what rate, when one side of the table prices the line and the
  // printed figures really multiply to the total. Otherwise the line is a sum.
  let qty = 1;
  let rate = amount;
  const priced = values.filter((v) => v.name === "€");
  if (priced.length === 1) {
    const p = priced[0];
    const from = columns.slice(0, p.at).map((c) => c.name).lastIndexOf("M/Q");
    const side = values.filter((v) => v.at >= from && v.at < p.at);
    const units = side.find((v) => v.name === "M/Q")?.n;
    const days = side.filter((v) => /^(P|T\/D|W|X)$/i.test(v.name)).reduce((a, v) => a + v.n, 0);
    const n = cents((units ?? 0) * (days || 1));
    if (from >= 0 && n > 0 && Math.abs(n * p.n - amount) <= n * 0.5 + 1) {
      const exact = cents(amount / n);
      qty = n;
      rate = exact;
    }
  }
  return { section, letter: letterOf(section, block), code: `${first[1]}.${first[2]}`, label: label || "Line without a name", qty, rate, amount: cents(qty * rate) };
}

// Lines carry rounded figures, so a row can be a few euros off the vendor's
// own sum. That difference goes into the biggest single line; anything larger
// means something wasn't read, and then only the vendor's sum is kept.
function settle(lines: Line[], target: number): Line[] | null {
  if (!lines.length) return target ? null : [];
  const diff = cents(target - lines.reduce((a, l) => a + l.amount, 0));
  if (Math.abs(diff) > lines.length * 0.6 + 1) return null;
  if (diff === 0) return lines;
  const big = [...lines].sort((a, b) => Number(b.qty === 1) - Number(a.qty === 1) || b.amount - a.amount)[0];
  const amount = cents(big.amount + diff);
  return amount < 0 ? null : lines.map((l) => (l === big ? { ...l, qty: 1, rate: amount, amount } : l));
}

export function readScopeBudget(pages: PdfWord[][]): ScopeBudget | null {
  const first = pages.findIndex((p) => {
    const text = p.map((w) => w.t).join(" ");
    return /SCoPE/i.test(text) && /1\.\s*(PRE-?PRODUCTION|VORPRODUKTION|VORBEREITUNG)/i.test(text) && /a\)/.test(text);
  });
  if (first < 0) return null;
  const top = rowsOf(pages[first]);
  const summary = readSummary(top);
  if (!summary.total || !summary.amounts.size) return null;

  const lines: Line[] = [];
  let columns: Column[] | null = null;
  for (const page of pages.slice(first + 1)) {
    for (const r of rowsOf(page)) {
      const head = columnsOf(r);
      if (head) {
        columns = head;
        continue;
      }
      const line = columns && readLine(r, columns);
      if (line && line.section <= 14) lines.push(line);
    }
  }

  const unread: string[] = [];
  const byCategory = new Map<CostCategory, ScopeSection>();
  for (const [key, amount] of summary.amounts) {
    const no = parseInt(key, 10);
    const letter = key.slice(String(no).length);
    const category = SECTIONS[no];
    const section = byCategory.get(category) ?? { category, amount: 0, detail: [] };
    byCategory.set(category, section);
    if (!amount) continue;
    section.amount = cents(section.amount + amount);
    const lettered = [1, 2, 3, 4, 5, 6, 7, 9, 13].includes(no);
    const mine = settle(lines.filter((l) => l.section === no && (!lettered || l.letter === letter)), amount);
    const sub = lettered && letter ? { sub: letter } : {};
    if (mine) for (const l of mine) section.detail.push({ label: `${no === 14 ? "BTS: " : ""}${l.label}`.slice(0, 120), qty: l.qty, rate: l.rate, code: l.code, ...sub });
    else {
      unread.push(key);
      section.detail.push({ label: "Not itemised", qty: 1, rate: amount, ...sub });
    }
  }

  // The summary's rows are rounded one by one, so they can be a euro or two
  // off its total. The total is what the vendor offers, so it wins.
  const sections = [...byCategory.values()];
  const off = cents(summary.total + summary.discount - summary.markup - sections.reduce((a, s) => a + s.amount, 0));
  if (off !== 0 && Math.abs(off) <= 5) {
    const [section, line] = sections.flatMap((s) => s.detail.filter((d) => d.qty === 1).map((d) => [s, d] as const)).sort((a, b) => b[1].rate - a[1].rate)[0] ?? [];
    if (section && line) {
      line.rate = cents(line.rate + off);
      section.amount = cents(section.amount + off);
    }
  }

  const heads = top.find((r) => r.length >= 2 && /\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(r[r.length - 1].t.trim()) && !/until|bis/i.test(textOf(r)));
  const until = /(?:until|bis)\D*(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(top.map(textOf).join("\n"));
  return {
    company: heads?.[0]?.t.trim() ?? null,
    title: heads && heads.length > 2 ? heads[1].t.trim() : null,
    validUntil: until ? `${until[3]}-${until[2].padStart(2, "0")}-${until[1].padStart(2, "0")}` : null,
    sections,
    markup: summary.markup,
    discount: summary.discount,
    total: summary.total,
    lineCount: sections.reduce((a, s) => a + s.detail.length, 0),
    unread,
  };
}
