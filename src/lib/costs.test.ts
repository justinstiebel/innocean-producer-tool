import { describe, expect, it } from "vitest";
import { bidLinesOf, bottomLine, compareBids, foldFollowUps, sumLines } from "./costs";

const bids = [
  { id: "a", vendor: "North", status: "received" as const, lines: { crew: 50000, equipment: 20000, post_production: 30000, production_fee: 12000, contingency: 5000 } },
  { id: "b", vendor: "South", status: "received" as const, lines: { crew: 70000, equipment: 21000, post_production: 29000, production_fee: 20000, contingency: 15000 } },
  { id: "c", vendor: "West", status: "received" as const, lines: { crew: 52000, equipment: 19000, production_fee: 10000 } },
];

describe("compareBids", () => {
  const cmp = compareBids(bids, { budgetTarget: 130000 });
  const by = (id: string) => cmp.bids.find((b) => b.id === id)!;

  it("adds up totals", () => {
    expect(by("a").total).toBe(117000);
    expect(by("a").direct).toBe(100000);
  });

  it("marks the lowest total", () => {
    expect(cmp.bids.filter((b) => b.lowestTotal).map((b) => b.id)).toEqual(["c"]);
  });

  it("flags a category well above the others", () => {
    expect(by("b").flags.some((f) => f.kind === "above_others" && f.category === "crew")).toBe(true);
    expect(by("a").flags.some((f) => f.kind === "above_others")).toBe(false);
  });

  it("flags what one bid leaves out", () => {
    expect(by("c").flags.some((f) => f.kind === "missing" && f.category === "post_production")).toBe(true);
  });

  it("flags high fee and contingency", () => {
    const flags = by("b").flags.map((f) => f.kind);
    expect(flags).toContain("fee_high");
    expect(flags).toContain("contingency_high");
    expect(by("a").flags.map((f) => f.kind)).not.toContain("fee_high");
  });

  it("flags bids over the budget target", () => {
    expect(by("b").flags.some((f) => f.kind === "over_budget")).toBe(true);
    expect(by("a").flags.some((f) => f.kind === "over_budget")).toBe(false);
  });

  it("works out what matching the lowest figures would save", () => {
    // b: crew 70k vs low 50k, equipment 21k vs 19k, post 29k is lowest
    expect(by("b").possibleSaving).toBe(22000);
  });

  it("leaves declined bids out of the benchmark", () => {
    const withDeclined = compareBids([...bids, { id: "d", vendor: "Cheap", status: "declined", lines: { crew: 1000 } }]);
    expect(withDeclined.bids.find((b) => b.id === "d")!.lowestTotal).toBe(false);
    expect(withDeclined.matrix.find((r) => r.category === "crew")!.low).toBe(50000);
  });
});

describe("bottomLine", () => {
  it("uses the awarded bid plus agency costs", () => {
    const cmp = compareBids([{ ...bids[0], status: "awarded" }, bids[1]]);
    const line = bottomLine(cmp.bids, [1800, 200], 130000)!;
    expect(line.production).toBe(117000);
    expect(line.agency).toBe(2000);
    expect(line.total).toBe(119000);
    expect(line.difference).toBe(11000);
    expect(line.productionLabel).toContain("awarded");
  });

  it("falls back to the lowest bid", () => {
    const cmp = compareBids(bids);
    expect(bottomLine(cmp.bids, [], null)!.productionLabel).toContain("West");
  });

  it("is empty with nothing to add up", () => {
    expect(bottomLine([], [], 1000)).toBeNull();
  });
});

describe("sumLines", () => {
  it("avoids float drift", () => {
    expect(sumLines({ crew: 0.1, talent: 0.2 })).toBe(0.3);
  });
});

describe("foldFollowUps", () => {
  it("adds follow-up lines to the main bid and drops the follow-up", () => {
    const { bids, lines } = foldFollowUps(
      [
        { id: "m", status: "awarded", kind: "main", follows_bid_id: null },
        { id: "f", status: "received", kind: "follow_up", follows_bid_id: "m" },
        { id: "x", status: "declined", kind: "follow_up", follows_bid_id: "m" },
      ],
      [
        { bid_id: "m", category: "talent", amount_net: 1000 },
        { bid_id: "f", category: "talent", amount_net: 500 },
        { bid_id: "x", category: "talent", amount_net: 9999 },
      ],
    );
    expect(bids.map((b) => b.id)).toEqual(["m"]);
    expect(lines.find((l) => l.bid_id === "m")?.amount_net).toBe(1500);
  });
});

describe("lines excluded or quoted separately", () => {
  it("names why a line is empty instead of calling it missing, and subtracts the discount", () => {
    const a = { id: "a", vendor: "A", status: "received" as const, lines: { crew: 50000, music_sound: 10000 } };
    const b = { id: "b", vendor: "B", status: "received" as const, ...bidLinesOf([{ category: "crew", amount_net: 52000 }, { category: "music_sound", amount_net: 0, line_status: "separate" }]), discount: 2000 };
    const c = { id: "c", vendor: "C", status: "received" as const, ...bidLinesOf([{ category: "crew", amount_net: 51000 }, { category: "music_sound", amount_net: 0, line_status: "excluded" }]) };
    const cmp = compareBids([a, b, c]);
    expect(cmp.bids[1].flags.find((f) => f.category === "music_sound")?.text).toMatch(/quoted separately/);
    expect(cmp.bids[2].flags.find((f) => f.category === "music_sound")?.text).toMatch(/excluded by the vendor/);
    expect(cmp.bids[1].total).toBe(50000);
  });
});
