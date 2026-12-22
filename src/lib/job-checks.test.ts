import { describe, expect, it } from "vitest";
import { fingerprint, healthOf, mergeChecks, ruleChecks, visibleItems, type RuleInput } from "./job-checks";

const base: RuleInput = {
  today: "2027-03-01",
  status: "in_production",
  budget: 250000,
  currentCost: 138000,
  awarded: true,
  mainBids: [{ vendor: "North Films", status: "awarded", total: 134000, hasFile: true }],
  bidMode: "triple",
  briefs: { creative: true, production: true, productionChangedAfterBids: false },
  treatments: [],
  timings: [
    { kind: "review", title: "PPM", starts_at: "2027-03-05T09:00:00Z", ends_at: null, location: null, notes: null },
    { kind: "delivery", title: "Delivery", starts_at: "2027-04-20T09:00:00Z", ends_at: null, location: null, notes: null },
  ],
  buyoutsToCheck: 0,
  buyoutsEnding: [],
  producers: 1,
  daysQuiet: 1,
  formatMoney: (n) => `€${n}`,
};

describe("ruleChecks", () => {
  it("is quiet on a healthy job", () => {
    expect(ruleChecks(base)).toEqual([]);
    expect(healthOf(ruleChecks(base))).toBe("on_track");
  });

  it("flags an exterior shoot without a weather day, and not once there is one", () => {
    const shoot = { kind: "shoot" as const, title: "Shoot day 1, coastal road", starts_at: "2027-03-10T06:00:00Z", ends_at: null, location: "Lisbon", notes: null };
    const flagged = ruleChecks({ ...base, timings: [...base.timings, shoot] });
    expect(flagged.find((i) => i.key.startsWith("weather"))).toMatchObject({ role: "architect", severity: "now" });
    const covered = ruleChecks({ ...base, timings: [...base.timings, shoot, { kind: "shoot", title: "Weather day", starts_at: "2027-03-11T06:00:00Z", ends_at: null, location: null, notes: null }] });
    expect(covered.find((i) => i.key.startsWith("weather"))).toBeUndefined();
  });

  it("calls out cost over budget; two blockers need attention, not stuck", () => {
    const items = ruleChecks({ ...base, currentCost: 260000, producers: 0 });
    expect(items.map((i) => i.key)).toEqual(expect.arrayContaining(["over-budget", "no-producer"]));
    expect(items.find((i) => i.key === "over-budget")?.severity).toBe("now");
    expect(healthOf(items)).toBe("attention");
  });

  it("treats a first high bid as normal flow while the others are still out", () => {
    const items = ruleChecks({
      ...base,
      status: "bidding",
      awarded: false,
      currentCost: 260000,
      mainBids: [{ vendor: "A", status: "received", total: 260000, hasFile: true }],
    });
    const over = items.find((i) => i.key === "over-budget");
    expect(over?.severity).toBe("soon");
    expect(over?.detail).toContain("wait for the other bids");
  });

  it("counts missing bids against the bidding mode", () => {
    const items = ruleChecks({ ...base, status: "bidding", awarded: false, mainBids: [{ vendor: "A", status: "received", total: 1, hasFile: true }] });
    expect(items.find((i) => i.key === "bids-missing")?.title).toBe("1 of 3 bids in");
  });

  it("warns about tight post and buyouts ending", () => {
    const items = ruleChecks({
      ...base,
      timings: [...base.timings, { kind: "shoot", title: "Studio day", starts_at: "2027-04-15T06:00:00Z", ends_at: null, location: "Studio 3", notes: null }],
      buyoutsEnding: [{ name: "Lead actress", ends_on: "2027-03-20", daysLeft: 19 }],
    });
    expect(items.find((i) => i.key === "tight-post")).toBeTruthy();
    expect(items.find((i) => i.key.startsWith("buyout-"))?.severity).toBe("now");
  });
});

describe("visibleItems and fingerprints", () => {
  const items = ruleChecks({ ...base, currentCost: 260000, daysQuiet: 8 });
  it("hides what's dismissed until it changes", () => {
    const fp = fingerprint(items[0]);
    expect(visibleItems(items, "all", new Set([fp])).length).toBe(items.length - 1);
    const changed = { ...items[0], detail: items[0].detail + " More." };
    expect(fingerprint(changed)).not.toBe(fp);
  });
  it("quiet shows only now items", () => {
    expect(visibleItems(items, "quiet", new Set()).every((i) => i.severity === "now")).toBe(true);
  });
});

describe("mergeChecks", () => {
  it("adds the assistant's items without repeating a rule", () => {
    const rules = ruleChecks({ ...base, currentCost: 260000 });
    const merged = mergeChecks(rules, {
      summary: "  Live, over budget.  ",
      items: [
        { key: "x", role: "cost", severity: "now", area: "cost", title: rules[0].title, detail: "dup", action: "a" },
        { key: "Night shoot!", role: "architect", severity: "soon", area: "treatments", title: "Treatment needs a night shoot", detail: "Bid has none.", action: "Ask North Films." },
      ],
    });
    expect(merged.summary).toBe("Live, over budget.");
    expect(merged.items.filter((i) => i.source === "ai").map((i) => i.key)).toEqual(["ai-night-shoot-"]);
  });
});
