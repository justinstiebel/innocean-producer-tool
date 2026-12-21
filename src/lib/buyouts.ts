import type { BuyoutKind } from "@/lib/database.types";

// Usage rights bought for a job, and when they run out.

export const BUYOUT_KINDS: BuyoutKind[] = ["actor", "voice", "music", "stock", "location", "other"];

export const BUYOUT_KIND_LABELS: Record<BuyoutKind, string> = {
  actor: "Actor",
  voice: "Voice",
  music: "Music",
  stock: "Stock footage",
  location: "Location",
  other: "Other",
};

export const MEDIA = ["all", "tv", "online", "social", "cinema", "ooh", "print", "radio", "pos", "internal"] as const;
export type Medium = (typeof MEDIA)[number];

export const MEDIA_LABELS: Record<Medium, string> = {
  all: "All media",
  tv: "TV",
  online: "Online video",
  social: "Social",
  cinema: "Cinema",
  ooh: "Out of home",
  print: "Print",
  radio: "Radio",
  pos: "Point of sale",
  internal: "Internal use",
};

export function isMedium(v: string): v is Medium {
  return (MEDIA as readonly string[]).includes(v);
}

export function mediaText(media: string[]): string {
  if (media.includes("all")) return MEDIA_LABELS.all;
  const known = media.filter(isMedium).map((m) => MEDIA_LABELS[m]);
  return known.length ? known.join(", ") : "Not set";
}

// How close a buyout is to running out. Dates are plain calendar days.
export type BuyoutStatus = "upcoming" | "active" | "soon" | "due" | "expired" | "perpetual";

export const STATUS_LABELS: Record<BuyoutStatus, string> = {
  upcoming: "Not started",
  active: "Active",
  soon: "Ends within 90 days",
  due: "Ends within 30 days",
  expired: "Expired",
  perpetual: "No end date",
};

const DAY = 86_400_000;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

// Today's date in Berlin as YYYY-MM-DD.
export function todayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function daysLeft(endsOn: string | null, today: string): number | null {
  if (!endsOn) return null;
  return dayNumber(endsOn) - dayNumber(today);
}

export function buyoutStatus(b: { starts_on: string; ends_on: string | null }, today: string): BuyoutStatus {
  if (dayNumber(b.starts_on) > dayNumber(today)) return "upcoming";
  const left = daysLeft(b.ends_on, today);
  if (left === null) return "perpetual";
  if (left < 0) return "expired";
  if (left <= 30) return "due";
  if (left <= 90) return "soon";
  return "active";
}

// Most urgent first: due, soon, then active by end date, then the rest.
const ORDER: Record<BuyoutStatus, number> = { due: 0, soon: 1, active: 2, upcoming: 3, perpetual: 4, expired: 5 };

export function sortByUrgency<T extends { starts_on: string; ends_on: string | null }>(rows: T[], today: string): T[] {
  return [...rows].sort((a, b) => {
    const s = ORDER[buyoutStatus(a, today)] - ORDER[buyoutStatus(b, today)];
    if (s) return s;
    return (a.ends_on ?? "9999") < (b.ends_on ?? "9999") ? -1 : (a.ends_on ?? "9999") > (b.ends_on ?? "9999") ? 1 : 0;
  });
}

export function leftText(endsOn: string | null, today: string): string {
  const left = daysLeft(endsOn, today);
  if (left === null) return "No end date";
  if (left < 0) return left === -1 ? "Ended yesterday" : `Ended ${-left} days ago`;
  if (left === 0) return "Ends today";
  if (left === 1) return "Ends tomorrow";
  return `${left} days left`;
}

export function formatDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

// "1 Mar 2027 – 28 Feb 2028" or "from 1 Mar 2027".
export function periodText(startsOn: string, endsOn: string | null): string {
  return endsOn ? `${formatDay(startsOn)} – ${formatDay(endsOn)}` : `from ${formatDay(startsOn)}`;
}

// Adds whole months to a date, for "12 months from the start" shortcuts.
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  // The period ends the day before the same date; if that date doesn't exist
  // (31 Jan + 1 month), it ends on the month's last day.
  if (d > last) target.setUTCDate(last);
  else target.setUTCDate(d - 1);
  return target.toISOString().slice(0, 10);
}
