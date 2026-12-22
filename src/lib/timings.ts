import { z } from "zod";
import type { TimingKind } from "@/lib/database.types";

// Timings are entered and shown in the agency's time zone and stored in UTC.
export const TIMEZONE = "Europe/Berlin";

export const TIMING_KINDS: TimingKind[] = ["meeting", "review", "deadline", "shoot", "delivery", "other"];

export const TIMING_KIND_LABELS: Record<TimingKind, string> = {
  meeting: "Meeting",
  review: "Review",
  deadline: "Deadline",
  shoot: "Shoot",
  delivery: "Delivery",
  other: "Other",
};

// ---------------------------------------------------------------------------
// Time zones without a library: find the zone's offset at a moment with Intl.
// ---------------------------------------------------------------------------

function offsetMinutes(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - utcMs) / 60_000);
}

// "2027-03-14T09:30" in the zone -> ISO UTC string. Returns null if malformed.
export function zonedToUtc(local: string, tz = TIMEZONE): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h = "0", mi = "0"] = m.slice(1);
  const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi);
  if (Number.isNaN(naive)) return null;
  // Two passes settle the offset around daylight-saving changes.
  let utc = naive - offsetMinutes(naive, tz) * 60_000;
  utc = naive - offsetMinutes(utc, tz) * 60_000;
  const check = new Date(utc);
  if (Number.isNaN(check.getTime())) return null;
  return check.toISOString();
}

// ISO UTC -> "2027-03-14T09:30" in the zone, for form inputs.
export function utcToZoned(iso: string, tz = TIMEZONE): string {
  const ms = new Date(iso).getTime();
  const local = new Date(ms + offsetMinutes(ms, tz) * 60_000);
  return local.toISOString().slice(0, 16);
}

export function formatWhen(startIso: string, endIso: string | null, allDay: boolean, tz = TIMEZONE): string {
  const day = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
  const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  if (allDay) {
    if (endIso && day(endIso) !== day(startIso)) return `${day(startIso)} – ${day(endIso)}`;
    return `${day(startIso)}, all day`;
  }
  if (!endIso) return `${day(startIso)}, ${time(startIso)}`;
  if (day(endIso) === day(startIso)) return `${day(startIso)}, ${time(startIso)}–${time(endIso)}`;
  return `${day(startIso)} ${time(startIso)} – ${day(endIso)} ${time(endIso)}`;
}

// Monday of the week, in the zone, as a sortable key and a label.
export function weekOf(iso: string, tz = TIMEZONE): { key: string; label: string } {
  const local = new Date(utcToZoned(iso, tz) + ":00Z");
  const dow = (local.getUTCDay() + 6) % 7;
  const monday = new Date(local.getTime() - dow * 86_400_000);
  const key = monday.toISOString().slice(0, 10);
  const label = `Week of ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(monday)}`;
  return { key, label };
}

// ---------------------------------------------------------------------------
// Form input
// ---------------------------------------------------------------------------

const email = z.string().trim().toLowerCase().email();

export function parseAttendees(input: string): { emails: string[]; invalid: string[] } {
  const parts = input.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    const r = email.safeParse(p.replace(/^<|>$/g, ""));
    if (r.success && r.data.length <= 254) {
      if (!emails.includes(r.data)) emails.push(r.data);
    } else invalid.push(p);
  }
  return { emails, invalid };
}

// ---------------------------------------------------------------------------
// Calendar files (RFC 5545)
// ---------------------------------------------------------------------------

export type IcsEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  description: string | null;
  attendees: string[];
  sequence: number;
  updatedAt: string;
};

function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Lines longer than 75 octets are folded with CRLF + space.
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function dateOnly(iso: string, tz: string, addDays = 0): string {
  const local = utcToZoned(iso, tz).slice(0, 10);
  const d = new Date(`${local}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export function buildIcs(
  events: IcsEvent[],
  opts: { host: string; organizer?: { email: string; name?: string } | null; method?: "PUBLISH" | "REQUEST"; tz?: string },
): string {
  const tz = opts.tz ?? TIMEZONE;
  const method = opts.method ?? "PUBLISH";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//INNOCEAN Production//Timings//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`];
  for (const e of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${e.id}@${opts.host}`);
    lines.push(`DTSTAMP:${stamp(e.updatedAt)}`);
    lines.push(`SEQUENCE:${e.sequence}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(e.startsAt, tz)}`);
      lines.push(`DTEND;VALUE=DATE:${dateOnly(e.endsAt ?? e.startsAt, tz, 1)}`);
    } else {
      lines.push(`DTSTART:${stamp(e.startsAt)}`);
      lines.push(`DTEND:${stamp(e.endsAt ?? new Date(new Date(e.startsAt).getTime() + 3_600_000).toISOString())}`);
    }
    lines.push(`SUMMARY:${icsText(e.title)}`);
    if (e.location) lines.push(`LOCATION:${icsText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`);
    if (opts.organizer && method === "REQUEST") {
      const cn = opts.organizer.name ? `;CN=${icsText(opts.organizer.name)}` : "";
      lines.push(`ORGANIZER${cn}:mailto:${opts.organizer.email}`);
      for (const a of e.attendees) lines.push(`ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${a}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function icsFileName(base: string): string {
  return `${base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "timings"}.ics`;
}

// ---------------------------------------------------------------------------
// Calendar views
// ---------------------------------------------------------------------------

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// The day a moment falls on here. An all-day date starts at local midnight,
// which is still the day before in UTC, so never cut the day off the ISO string.
export const localDay = (iso: string, tz = TIMEZONE) => utcToZoned(iso, tz).slice(0, 10);

// The local days a date covers, first to last (capped at 62).
export function daysCovered(startIso: string, endIso: string | null, allDay = false, tz = TIMEZONE): string[] {
  const first = utcToZoned(startIso, tz).slice(0, 10);
  let last = endIso ? utcToZoned(endIso, tz).slice(0, 10) : first;
  // A timed event ending at midnight belongs to the day before.
  if (!allDay && endIso && last > first && utcToZoned(endIso, tz).slice(11, 16) === "00:00") last = addDays(last, -1);
  const out = [first];
  while (out.length < 62 && out[out.length - 1] < last) out.push(addDays(out[out.length - 1], 1));
  return out;
}

export function todayLocal(tz = TIMEZONE): string {
  return utcToZoned(new Date().toISOString(), tz).slice(0, 10);
}

export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return addDays(day, -((d.getUTCDay() + 6) % 7));
}

// Weeks (Monday first) covering a month, as day strings.
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const start = mondayOf(first);
  const weeks: string[][] = [];
  let day = start;
  do {
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
    weeks.push(week);
    day = addDays(day, 7);
  } while (day.slice(0, 7) === month);
  return weeks;
}

export function weekDays(day: string): string[] {
  const monday = mondayOf(day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export { addDays as shiftDay };

export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-01T00:00:00Z`));
}

export function dayLabel(day: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    ...(style === "long" ? { month: "short" } : {}),
  }).format(new Date(`${day}T00:00:00Z`));
}

export function timeLabel(iso: string, tz = TIMEZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
