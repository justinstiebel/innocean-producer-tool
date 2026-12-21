// Lines a vendor's timing up against the agency's original: the same
// milestone (by type and name) side by side, with how many days it moved.

export type CompareDate = { id: string; kind: string; title: string; starts_at: string; ends_at: string | null; all_day?: boolean; source: string | null };

export type CompareRow = {
  label: string;
  kind: string;
  agency: CompareDate | null;
  vendors: Record<string, { date: CompareDate; shift: number | null } | null>;
};

const STOP = new Set(["the", "a", "an", "and", "of", "for", "with", "to", "day", "days", "der", "die", "das", "und", "mit"]);
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9äöüß ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );

export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.min(x.size, y.size);
}

const day = (iso: string) => Date.parse(iso.slice(0, 10));
const shiftDays = (from: string, to: string) => Math.round((day(to) - day(from)) / 86_400_000);

// Best vendor match for an agency date: same type, closest name; if names
// don't help, the nearest date of the same type within three weeks.
function bestMatch(a: CompareDate, pool: CompareDate[]): CompareDate | null {
  const same = pool.filter((v) => v.kind === a.kind);
  let best: CompareDate | null = null;
  let score = 0;
  for (const v of same) {
    const s = similarity(a.title, v.title);
    if (s > score) {
      best = v;
      score = s;
    }
  }
  if (best && score >= 0.5) return best;
  const near = same
    .map((v) => ({ v, d: Math.abs(shiftDays(a.starts_at, v.starts_at)) }))
    .filter((x) => x.d <= 21)
    .sort((x, y) => x.d - y.d)[0];
  return near ? near.v : null;
}

export function compareTimings(dates: CompareDate[]): { vendors: string[]; rows: CompareRow[] } {
  const agency = dates.filter((d) => !d.source).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const vendors = [...new Set(dates.map((d) => d.source).filter((s): s is string => Boolean(s)))].sort((a, b) => a.localeCompare(b));
  const left = new Map(vendors.map((v) => [v, dates.filter((d) => d.source === v)]));
  const rows: CompareRow[] = agency.map((a) => {
    const row: CompareRow = { label: a.title, kind: a.kind, agency: a, vendors: {} };
    for (const v of vendors) {
      const pool = left.get(v)!;
      const m = bestMatch(a, pool);
      if (m) {
        left.set(v, pool.filter((p) => p !== m));
        row.vendors[v] = { date: m, shift: shiftDays(a.starts_at, m.starts_at) };
      } else row.vendors[v] = null;
    }
    return row;
  });
  // What vendors have that the original doesn't.
  for (const v of vendors) {
    for (const d of left.get(v)!) {
      rows.push({ label: d.title, kind: d.kind, agency: null, vendors: Object.fromEntries(vendors.map((x) => [x, x === v ? { date: d, shift: null } : null])) });
    }
  }
  rows.sort((x, y) => (x.agency?.starts_at ?? Object.values(x.vendors).find(Boolean)!.date.starts_at).localeCompare(y.agency?.starts_at ?? Object.values(y.vendors).find(Boolean)!.date.starts_at));
  return { vendors, rows };
}
