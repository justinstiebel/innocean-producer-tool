// What if one date slips, or takes longer? Works out where every later date
// would land. Pure functions: the job's calendar is never touched.

import type { TimingKind } from "@/lib/database.types";
import { daysCovered, shiftDay } from "@/lib/timings";

export type PlanDate = {
  id: string;
  kind: TimingKind;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  source: string | null;
};

export type TimingScenario = {
  anchor: string | null; // the date that changes
  mode: "slips" | "longer"; // starts later, or starts on time and runs over
  days: number; // calendar days
  protect: string | null; // this date and everything after it must not move
  stays: string[]; // dates the producer says are not affected
};

export type PlanRow = {
  date: PlanDate;
  from: [string, string]; // first and last day as planned
  to: [string, string];
  moved: number; // days the last day moves by
  isAnchor: boolean;
  protected: boolean;
  // Moved past the date that must not move.
  clash: boolean;
};

export type PlanResult = {
  rows: PlanRow[];
  moved: number;
  clashes: PlanRow[];
  // Days missing before the protected date.
  short: number;
  end: { row: PlanRow } | null; // the last delivery, or the last date of all
};

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86_400_000);
export const isWeekend = (day: string) => [0, 6].includes(new Date(utc(day)).getUTCDay());

function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${year}-${String(Math.floor(f / 31)).padStart(2, "0")}-${String((f % 31) + 1).padStart(2, "0")}`;
}

// Public holidays in all of Germany, where the agency works.
export function isHoliday(day: string): boolean {
  if (["01-01", "05-01", "10-03", "12-25", "12-26"].includes(day.slice(5))) return true;
  const easter = easterSunday(Number(day.slice(0, 4)));
  return [-2, 1, 39, 50].some((n) => shiftDay(easter, n) === day);
}

const isOff = (day: string) => isWeekend(day) || isHoliday(day);

// Office work that would land on a day off goes to the next working day.
function toWorkingDay(day: string): string {
  let d = day;
  while (isOff(d)) d = shiftDay(d, 1);
  return d;
}

export function whatIfTiming(dates: PlanDate[], s: TimingScenario): PlanResult {
  const plan = dates
    .map((date) => {
      const covered = daysCovered(date.starts_at, date.ends_at, date.all_day);
      return { date, from: [covered[0], covered[covered.length - 1]] as [string, string] };
    })
    .sort((a, b) => a.date.starts_at.localeCompare(b.date.starts_at));

  const anchor = plan.find((p) => p.date.id === s.anchor);
  const guard = s.protect === s.anchor ? undefined : plan.find((p) => p.date.id === s.protect);

  const rows: PlanRow[] = plan.map((p) => {
    const isAnchor = p === anchor;
    const isProtected = Boolean(guard && p.date.starts_at >= guard.date.starts_at);
    // After the anchor in time; what runs alongside a longer shoot stays put.
    const after = anchor && !isAnchor && (s.mode === "longer" ? p.from[0] > anchor.from[1] || (p.from[0] === anchor.from[1] && p.date.starts_at > (anchor.date.ends_at ?? anchor.date.starts_at)) : p.date.starts_at > anchor.date.starts_at);
    const moves = s.days > 0 && (isAnchor || (after && !isProtected && !s.stays.includes(p.date.id)));
    let to = p.from;
    if (moves) {
      const land = (day: string) => {
        const d = shiftDay(day, s.days);
        // Shoots and anything already planned on a day off may land on one.
        return p.date.kind === "shoot" || isOff(day) ? d : toWorkingDay(d);
      };
      if (isAnchor && s.mode === "longer") to = [p.from[0], land(p.from[1])];
      else {
        const start = land(p.from[0]);
        const end = land(p.from[1]);
        to = [start, end < start ? start : end];
      }
    }
    return {
      date: p.date,
      from: p.from,
      to,
      moved: daysBetween(p.from[1], to[1]),
      isAnchor,
      protected: isProtected,
      // It was clear of the protected date and now runs into it.
      clash: Boolean(guard && !isProtected && ((p.from[1] < guard.from[0] && to[1] >= guard.from[0]) || (p.from[1] === guard.from[0] && to[1] > guard.from[0]))),
    };
  });

  const clashes = rows.filter((r) => r.clash);
  const latest = clashes.reduce((m, r) => (r.to[1] > m ? r.to[1] : m), "");
  const lastPlanned = clashes.reduce((m, r) => (r.from[1] > m ? r.from[1] : m), "");
  // Short by as many days as it takes to have the last of them clear again.
  const limit = guard ? (lastPlanned < guard.from[0] ? shiftDay(guard.from[0], -1) : guard.from[0]) : "";
  const deliveries = rows.filter((r) => r.date.kind === "delivery");
  const pool = deliveries.length ? deliveries : rows;
  return {
    rows,
    moved: rows.filter((r) => r.moved !== 0).length,
    clashes,
    short: clashes.length ? Math.max(1, daysBetween(limit, latest)) : 0,
    end: pool.length ? { row: pool.reduce((m, r) => (r.from[1] >= m.from[1] ? r : m)) } : null,
  };
}
