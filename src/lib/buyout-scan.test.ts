import { describe, expect, it } from "vitest";
import { buyoutScanPrompt, toProposals, type BuyoutScan } from "./buyout-scan";

const base = {
  line: "Talent usage",
  verdict: "buyout" as const,
  reason: "Talent usage fee, 12 months online, EU",
  kind: "actor" as const,
  name: "Lead actor",
  holder: null,
  media: ["online" as const],
  territories: "EU",
  term_months: 12,
  starts_on: null,
  ends_on: null,
  fee: 12000,
  renewal_terms: null,
  replaces_buyout_id: null,
};

describe("toProposals", () => {
  it("keeps buyouts and unsure lines, drops the rest", () => {
    const scan: BuyoutScan = {
      lines: [base, { ...base, line: "Catering", verdict: "not_buyout" }, { ...base, line: "Talent fee", verdict: "unsure" }],
    };
    const rows = toProposals(scan, "bid-1", new Set());
    expect(rows.map((r) => r.verdict)).toEqual(["buyout", "unsure"]);
    expect(rows[0]).toMatchObject({ bid_id: "bid-1", term_months: 12, starts_on: null, ends_on: null, source: "ai" });
  });

  it("works out the end from a stated start and term, never guesses a start", () => {
    const rows = toProposals({ lines: [{ ...base, starts_on: "2027-03-01" }] }, "b", new Set());
    expect(rows[0].ends_on).toBe("2028-02-29");
  });

  it("drops bad dates, odd terms, negative fees and unknown buyout ids", () => {
    const rows = toProposals(
      { lines: [{ ...base, starts_on: "March", term_months: 1.5, fee: -3, replaces_buyout_id: "not-ours" }] },
      "b",
      new Set(["ours"]),
    );
    expect(rows[0]).toMatchObject({ starts_on: null, term_months: null, fee: null, replaces_buyout_id: null });
    const kept = toProposals({ lines: [{ ...base, replaces_buyout_id: "ours" }] }, "b", new Set(["ours"]));
    expect(kept[0].replaces_buyout_id).toBe("ours");
  });

  it("collapses media to all when all is chosen", () => {
    const rows = toProposals({ lines: [{ ...base, media: ["tv", "all"] }] }, "b", new Set());
    expect(rows[0].media).toEqual(["all"]);
  });
});

describe("buyoutScanPrompt", () => {
  it("names the follow-up and lists existing buyouts", () => {
    const text = buyoutScanPrompt({
      vendor: "North Films",
      currency: "EUR",
      followUpOf: "North Films",
      lines: [{ category: "talent", amount: 8000, note: "usage 12m" }],
      notes: null,
      existing: [{ id: "x1", kind: "actor", name: "Lead", media: ["tv"], territories: "DACH", starts_on: "2027-01-01", ends_on: "2028-01-01" }],
      hasFile: false,
    });
    expect(text).toContain("follow-up");
    expect(text).toContain("id x1");
    expect(text).toContain("No bid document");
  });
});
