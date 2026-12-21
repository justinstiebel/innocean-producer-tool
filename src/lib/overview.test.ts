import { describe, expect, it } from "vitest";
import { flagsFor, sortForOverview, type JobFacts } from "./overview";

const base: JobFacts = {
  id: "a", number: "KSKBPE26-501", title: "Launch", client: null, status: "bidding", producers: ["Pia"],
  lastActivityAt: null, daysQuiet: 2, nextDate: null, daysToNext: null, bids: 2, awarded: null, briefs: 2, treatments: 1, buyoutsDue: 0, createdAt: "2026-12-01",
};

describe("flagsFor", () => {
  it("is quiet on a healthy job", () => {
    expect(flagsFor(base)).toEqual([]);
  });
  it("flags quiet jobs, missing producers and buyouts", () => {
    const f = flagsFor({ ...base, daysQuiet: 20, producers: [], buyoutsDue: 1 }).map((x) => x.text);
    expect(f).toContain("Nothing has happened for 20 days");
    expect(f).toContain("No producer on the job");
    expect(f).toContain("1 buyout runs out within 30 days");
  });
  it("flags a live job without dates or an awarded bid", () => {
    const f = flagsFor({ ...base, status: "in_production" }).map((x) => x.text);
    expect(f).toEqual(["No bid marked as awarded", "No dates ahead in the timings"]);
  });
  it("leaves completed jobs alone", () => {
    expect(flagsFor({ ...base, status: "closed", daysQuiet: 90 })).toEqual([]);
  });
});

describe("sortForOverview", () => {
  it("puts flagged active jobs first and completed jobs last", () => {
    const rows = [
      { facts: { ...base, id: "done", status: "closed" as const }, flags: [] },
      { facts: { ...base, id: "ok" }, flags: [] },
      { facts: { ...base, id: "stuck" }, flags: [{ tone: "bad" as const, text: "x" }] },
    ];
    expect(sortForOverview(rows).map((r) => r.facts.id)).toEqual(["stuck", "ok", "done"]);
  });
});
