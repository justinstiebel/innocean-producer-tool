import type { TimingKind } from "@/lib/database.types";
import { TIMEZONE, zonedToUtc } from "@/lib/timings";

// Reads a vendor's calendar file (.ics, as Outlook, Google and Apple
// Calendar export it) into plain dates. Repeating events are left out and
// counted, since a shoot schedule rarely repeats.

export type ImportedEvent = {
  uid: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  notes: string | null;
  kind: TimingKind;
};

export type IcsImport = { events: ImportedEvent[]; skippedRepeating: number; skippedBroken: number; calendarName: string | null };

export const MAX_ICS_BYTES = 512 * 1024;
export const MAX_IMPORTED_EVENTS = 500;

// Outlook writes Windows zone names; these are the ones a European agency meets.
const WINDOWS_ZONES: Record<string, string> = {
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "Central European Standard Time": "Europe/Warsaw",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "E. Europe Standard Time": "Europe/Chisinau",
  "FLE Standard Time": "Europe/Kiev",
  "GTB Standard Time": "Europe/Bucharest",
  "Eastern Standard Time": "America/New_York",
  "Pacific Standard Time": "America/Los_Angeles",
  "Korea Standard Time": "Asia/Seoul",
  "UTC": "UTC",
};

function zoneFor(tzid: string | undefined): string {
  if (!tzid) return TIMEZONE;
  const clean = tzid.replace(/^"|"$/g, "").replace(/^\/[^/]+\/[^/]+\//, "");
  if (WINDOWS_ZONES[clean]) return WINDOWS_ZONES[clean];
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: clean });
    return clean;
  } catch {
    return TIMEZONE;
  }
}

// RFC 5545 3.1: a line starting with a space or tab continues the one before.
function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescapeText(s: string): string {
  return s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}

type Prop = { name: string; params: Record<string, string>; value: string };

function parseLine(line: string): Prop | null {
  // NAME;PARAM=x;PARAM="y:z":value — the first colon outside quotes ends the name part.
  let inQuote = false;
  let split = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ":" && !inQuote) {
      split = i;
      break;
    }
  }
  if (split < 1) return null;
  const [name, ...rawParams] = line.slice(0, split).split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(split + 1) };
}

// A DTSTART/DTEND value to UTC ISO, and whether it is a whole day.
export function readIcsDate(prop: Prop): { iso: string; allDay: boolean } | null {
  const v = prop.value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly || prop.params.VALUE === "DATE") {
    const m = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    const iso = zonedToUtc(`${m[1]}-${m[2]}-${m[3]}`);
    return iso ? { iso, allDay: true } : null;
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  const iso = m[7] ? zonedToUtc(local, "UTC") : zonedToUtc(local, zoneFor(prop.params.TZID));
  return iso ? { iso, allDay: false } : null;
}

// Guess the kind from the title; producers can change it afterwards.
export function guessKind(title: string): TimingKind {
  const t = title.toLowerCase();
  if (/\b(shoot|dreh|drehtag|filming|principal photography|recce|tech scout|location scout)\b/.test(t)) return "shoot";
  if (/\b(deliver|delivery|abgabe|lieferung|masters?|final files|air ?date|on ?air)\b/.test(t)) return "delivery";
  if (/\b(deadline|due|frist|bid due|bids due)\b/.test(t)) return "deadline";
  if (/\b(offline|online|review|approval|abnahme|grade|grading|mix|presentation|präsentation)\b/.test(t)) return "review";
  if (/\b(ppm|pre-?production|meeting|call|kick-?off|briefing|casting)\b/.test(t)) return "meeting";
  return "other";
}

export function parseIcs(text: string): IcsImport {
  const lines = unfold(text);
  const events: ImportedEvent[] = [];
  let skippedRepeating = 0;
  let skippedBroken = 0;
  let calendarName: string | null = null;
  let current: Prop[] | null = null;
  let depth = 0; // nested components inside an event (alarms)

  for (const line of lines) {
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      current = [];
      depth = 0;
      continue;
    }
    if (current && upper.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (current && upper.startsWith("END:") && upper !== "END:VEVENT") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (upper === "END:VEVENT" && current) {
      const props = current;
      current = null;
      const get = (n: string) => props.find((p) => p.name === n);
      if (get("RRULE") || get("RDATE")) {
        skippedRepeating++;
        continue;
      }
      // A changed single occurrence of a repeating event: left out with it.
      if (get("RECURRENCE-ID")) continue;
      if ((get("STATUS")?.value ?? "").toUpperCase() === "CANCELLED") continue;
      const start = get("DTSTART") ? readIcsDate(get("DTSTART")!) : null;
      const title = unescapeText(get("SUMMARY")?.value ?? "").slice(0, 160);
      if (!start || !title) {
        skippedBroken++;
        continue;
      }
      let end = get("DTEND") ? readIcsDate(get("DTEND")!) : null;
      if (end && start.allDay && end.allDay) {
        // DTEND of a whole-day event is the day after the last day.
        const last = new Date(new Date(end.iso).getTime() - 86_400_000).toISOString();
        end = last > start.iso ? { iso: last, allDay: true } : null;
      }
      if (end && end.iso < start.iso) end = null;
      const uid = (get("UID")?.value.trim() || `${start.iso}-${title}`).slice(0, 300);
      events.push({
        uid,
        title,
        startsAt: start.iso,
        endsAt: end?.iso ?? null,
        allDay: start.allDay,
        location: unescapeText(get("LOCATION")?.value ?? "").slice(0, 200) || null,
        notes: unescapeText(get("DESCRIPTION")?.value ?? "").slice(0, 2000) || null,
        kind: guessKind(title),
      });
      continue;
    }
    if (current) {
      if (depth === 0) {
        const p = parseLine(line);
        if (p) current.push(p);
      }
      continue;
    }
    const p = parseLine(line);
    if (p?.name === "X-WR-CALNAME") calendarName = unescapeText(p.value).slice(0, 120) || null;
  }

  // The same UID twice in one file: keep the last.
  const byUid = new Map(events.map((e) => [e.uid, e]));
  return { events: [...byUid.values()], skippedRepeating, skippedBroken, calendarName };
}
