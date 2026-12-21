import { describe, expect, it } from "vitest";
import { buildIcs, formatWhen, icsFileName, parseAttendees, utcToZoned, weekOf, zonedToUtc } from "./timings";

describe("time zones", () => {
  it("reads Berlin winter and summer time", () => {
    expect(zonedToUtc("2027-01-15T09:30")).toBe("2027-01-15T08:30:00.000Z");
    expect(zonedToUtc("2027-07-15T09:30")).toBe("2027-07-15T07:30:00.000Z");
  });

  it("handles the days the clocks change", () => {
    // 29 March 2027: clocks go forward at 02:00 on 28 March.
    expect(zonedToUtc("2027-03-28T12:00")).toBe("2027-03-28T10:00:00.000Z");
    expect(zonedToUtc("2027-10-31T12:00")).toBe("2027-10-31T11:00:00.000Z");
  });

  it("goes back to local time for forms", () => {
    expect(utcToZoned("2027-07-15T07:30:00.000Z")).toBe("2027-07-15T09:30");
  });

  it("refuses odd input", () => {
    expect(zonedToUtc("15.07.2027")).toBeNull();
    expect(zonedToUtc("")).toBeNull();
  });

  it("dates alone mean midnight", () => {
    expect(zonedToUtc("2027-07-15")).toBe("2027-07-14T22:00:00.000Z");
  });
});

describe("showing timings", () => {
  it("writes when, plainly", () => {
    expect(formatWhen("2027-07-15T07:30:00Z", "2027-07-15T09:00:00Z", false)).toBe("Thu 15 Jul, 09:30–11:00");
    expect(formatWhen("2027-07-14T22:00:00Z", null, true)).toBe("Thu 15 Jul, all day");
    expect(formatWhen("2027-07-14T22:00:00Z", "2027-07-16T22:00:00Z", true)).toBe("Thu 15 Jul – Sat 17 Jul");
  });

  it("groups by Monday", () => {
    expect(weekOf("2027-07-15T07:30:00Z")).toEqual({ key: "2027-07-12", label: "Week of 12 July" });
    // Sunday 23:30 in Berlin is still that week.
    expect(weekOf("2027-07-18T21:30:00Z").key).toBe("2027-07-12");
  });
});

describe("attendees", () => {
  it("takes commas, spaces and semicolons, drops repeats", () => {
    expect(parseAttendees("a@innocean.eu, B@innocean.eu; a@innocean.eu\n<c@prod.de>")).toEqual({
      emails: ["a@innocean.eu", "b@innocean.eu", "c@prod.de"],
      invalid: [],
    });
    expect(parseAttendees("anna, x@y").invalid).toEqual(["anna", "x@y"]);
  });
});

describe("calendar files", () => {
  const event = {
    id: "abc",
    title: "PPM, final; with client",
    startsAt: "2027-07-15T07:30:00.000Z",
    endsAt: null,
    allDay: false,
    location: "Frankfurt",
    description: "Bring the boards\nand the treatment",
    attendees: ["anna@innocean.eu"],
    sequence: 2,
    updatedAt: "2027-07-01T10:00:00.000Z",
  };

  it("makes an invite with attendees and escaped text", () => {
    const ics = buildIcs([event], { host: "prod.example.com", method: "REQUEST", organizer: { email: "pia@innocean.eu", name: "Pia" } }).replace(/\r\n /g, "");
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain("UID:abc@prod.example.com");
    expect(ics).toContain("DTSTART:20270715T073000Z");
    expect(ics).toContain("DTEND:20270715T083000Z");
    expect(ics).toContain("SUMMARY:PPM\\, final\\; with client");
    expect(ics).toContain("DESCRIPTION:Bring the boards\\nand the treatment");
    expect(ics).toContain("SEQUENCE:2");
    expect(ics).toContain("ORGANIZER;CN=Pia:mailto:pia@innocean.eu");
    expect(ics).toContain("ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:anna@innocean.eu");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("a schedule download lists dates without inviting anyone", () => {
    const ics = buildIcs([event], { host: "h", organizer: { email: "pia@innocean.eu" } });
    expect(ics).toContain("METHOD:PUBLISH");
    expect(ics).not.toContain("ATTENDEE");
  });

  it("all-day events use dates, end exclusive", () => {
    const ics = buildIcs([{ ...event, allDay: true, startsAt: "2027-07-14T22:00:00.000Z" }], { host: "h" });
    expect(ics).toContain("DTSTART;VALUE=DATE:20270715");
    expect(ics).toContain("DTEND;VALUE=DATE:20270716");
  });

  it("folds long lines at 75 octets", () => {
    const ics = buildIcs([{ ...event, description: "ä".repeat(200) }], { host: "h" });
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("safe file names", () => {
    expect(icsFileName("KSKBPE26-501 Shoot day / Hamburg")).toBe("KSKBPE26-501-Shoot-day-Hamburg.ics");
  });
});

import { daysCovered, monthGrid, shiftMonth, weekDays } from "./timings";

describe("calendar helpers", () => {
  it("lays out a month in Monday-first weeks", () => {
    const g = monthGrid("2027-03");
    expect(g[0][0]).toBe("2027-03-01");
    expect(g.at(-1)!.at(-1)).toBe("2027-04-04");
    expect(g.every((w) => w.length === 7)).toBe(true);
  });
  it("finds the days a date covers, in Berlin time", () => {
    expect(daysCovered("2027-03-21T23:00:00.000Z", "2027-03-22T23:00:00.000Z", true)).toEqual(["2027-03-22", "2027-03-23"]);
    expect(daysCovered("2027-03-10T09:00:00.000Z", "2027-03-10T23:00:00.000Z")).toEqual(["2027-03-10"]);
    expect(daysCovered("2027-03-10T09:00:00.000Z", null)).toEqual(["2027-03-10"]);
    expect(daysCovered("2027-03-10T09:00:00.000Z", "2027-03-10T23:00:00.000Z")).toEqual(["2027-03-10"]);
  });
  it("moves months and weeks", () => {
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(weekDays("2027-03-10")[0]).toBe("2027-03-08");
  });
});
