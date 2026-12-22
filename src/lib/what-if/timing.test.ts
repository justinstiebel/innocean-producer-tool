import { describe, expect, it } from "vitest";
import { isHoliday, whatIfTiming, type PlanDate, type TimingScenario } from "./timing";
import type { TimingKind } from "@/lib/database.types";

const at = (id: string, kind: TimingKind, first: string, last?: string): PlanDate => ({ id, kind, title: id, starts_at: last ? `${first}T00:00:00+01:00` : `${first}T10:00:00+01:00`, ends_at: last ? `${last}T23:59:00+01:00` : null, all_day: Boolean(last), source: null });
const plan = [
  at("ppm", "meeting", "2027-01-29"), // Fri
  at("shoot", "shoot", "2027-02-11", "2027-02-14"), // Thu to Sun
  at("travel", "other", "2027-02-15", "2027-02-15"),
  at("offline", "review", "2027-02-26"), // Fri
  at("master", "delivery", "2027-03-19"), // Fri
];
const s = (o: Partial<TimingScenario>): TimingScenario => ({ anchor: null, mode: "slips", days: 0, protect: null, stays: [], ...o });
const to = (r: ReturnType<typeof whatIfTiming>, id: string) => r.rows.find((x) => x.date.id === id)!.to;

describe("what if: timing", () => {
  it("changes nothing without a change", () => {
    expect(whatIfTiming(plan, s({})).moved).toBe(0);
  });
  it("moves everything after a slip, not what came before", () => {
    const r = whatIfTiming(plan, s({ anchor: "shoot", days: 7 }));
    expect(to(r, "ppm")[0]).toBe("2027-01-29");
    expect(to(r, "shoot")).toEqual(["2027-02-18", "2027-02-21"]);
    // Good Friday 2027 is 26 March, Easter Monday the 29th.
    expect(to(r, "master")[1]).toBe("2027-03-30");
    expect(r.end?.row.date.id).toBe("master");
  });
  it("a lost shoot day makes the shoot longer and keeps its start", () => {
    const r = whatIfTiming(plan, s({ anchor: "shoot", mode: "longer", days: 1 }));
    expect(to(r, "shoot")).toEqual(["2027-02-11", "2027-02-15"]);
    expect(to(r, "travel")[0]).toBe("2027-02-16");
    // A Friday review lands on Saturday, so it goes to Monday.
    expect(to(r, "offline")[0]).toBe("2027-03-01");
  });
  it("holds a protected date and says how many days are short", () => {
    const r = whatIfTiming(plan, s({ anchor: "ppm", days: 14, protect: "shoot" }));
    expect(to(r, "shoot")[0]).toBe("2027-02-11");
    expect(to(r, "master")[1]).toBe("2027-03-19");
    expect(r.clashes.map((c) => c.date.id)).toEqual(["ppm"]);
    expect(r.short).toBe(2);
  });
  it("leaves alone what the producer says is not affected", () => {
    expect(to(whatIfTiming(plan, s({ anchor: "shoot", days: 3, stays: ["travel"] })), "travel")[0]).toBe("2027-02-15");
  });
  it("knows the German holidays", () => {
    expect(["2027-03-26", "2027-03-29", "2027-05-06", "2027-05-17", "2027-12-25"].every(isHoliday)).toBe(true);
    expect(isHoliday("2027-03-25")).toBe(false);
  });
});
