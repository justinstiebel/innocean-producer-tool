import { describe, expect, it } from "vitest";
import { guessKind, parseIcs } from "./ics-import";

const OUTLOOK = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:North Films – TUCSON",
  "BEGIN:VTIMEZONE",
  "TZID:W. Europe Standard Time",
  "BEGIN:STANDARD",
  "DTSTART:16010101T030000",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "UID:ppm-1@north",
  "SUMMARY:PPM with agency",
  "DTSTART;TZID=W. Europe Standard Time:20270310T100000",
  "DTEND;TZID=W. Europe Standard Time:20270310T120000",
  "LOCATION:North Films\\, Hamburg",
  "DESCRIPTION:Bring the casting\\nand wardrobe",
  "BEGIN:VALARM",
  "TRIGGER:-PT15M",
  "DESCRIPTION:Reminder",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:shoot@north",
  "SUMMARY:Shoot days",
  "DTSTART;VALUE=DATE:20270322",
  "DTEND;VALUE=DATE:20270324",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:weekly@north",
  "SUMMARY:Weekly status call",
  "DTSTART:20270301T090000Z",
  "RRULE:FREQ=WEEKLY",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:delivery@north",
  "SUMMARY:Delivery of final ",
  " masters",
  "DTSTART:20270415T150000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:gone@north",
  "SUMMARY:Old recce",
  "STATUS:CANCELLED",
  "DTSTART:20270301T090000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseIcs", () => {
  const r = parseIcs(OUTLOOK);

  it("reads the calendar name and skips repeating and cancelled events", () => {
    expect(r.calendarName).toBe("North Films – TUCSON");
    expect(r.skippedRepeating).toBe(1);
    expect(r.events.map((e) => e.uid)).toEqual(["ppm-1@north", "shoot@north", "delivery@north"]);
  });

  it("converts Windows zone names to Berlin time and keeps text", () => {
    const ppm = r.events[0];
    expect(ppm.startsAt).toBe("2027-03-10T09:00:00.000Z");
    expect(ppm.endsAt).toBe("2027-03-10T11:00:00.000Z");
    expect(ppm.location).toBe("North Films, Hamburg");
    expect(ppm.notes).toBe("Bring the casting\nand wardrobe");
    expect(ppm.kind).toBe("meeting");
  });

  it("turns whole-day ranges into first and last day", () => {
    const shoot = r.events[1];
    expect(shoot.allDay).toBe(true);
    expect(shoot.startsAt).toBe("2027-03-21T23:00:00.000Z");
    expect(shoot.endsAt).toBe("2027-03-22T23:00:00.000Z");
    expect(shoot.kind).toBe("shoot");
  });

  it("unfolds long lines", () => {
    expect(r.events[2].title).toBe("Delivery of final masters");
    expect(r.events[2].kind).toBe("delivery");
  });

  it("ignores rubbish", () => {
    expect(parseIcs("hello").events).toEqual([]);
    expect(parseIcs("BEGIN:VEVENT\nSUMMARY:No date\nEND:VEVENT").skippedBroken).toBe(1);
  });
});

describe("guessKind", () => {
  it("knows German and English words", () => {
    expect(guessKind("Drehtag 1")).toBe("shoot");
    expect(guessKind("Abnahme Offline")).toBe("review");
    expect(guessKind("Bids due")).toBe("deadline");
    expect(guessKind("Lunch")).toBe("other");
  });
});
