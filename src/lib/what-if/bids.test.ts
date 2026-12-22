import { describe, expect, it } from "vitest";
import { AS_BID, citiesIn, companyOf, perUnit, whatIfBids, type WhatIfBid } from "./bids";
import type { BidSubLine, CostCategory } from "@/lib/database.types";

const d = (label: string, qty: number, rate: number): BidSubLine => ({ label, qty, rate });
const line = (category: CostCategory, detail: BidSubLine[] | number, status: "quoted" | "excluded" | "separate" = "quoted") => ({
  category,
  status,
  detail: Array.isArray(detail) ? detail : null,
  amount: Array.isArray(detail) ? detail.reduce((a, x) => a + x.qty * x.rate, 0) : detail,
});
const bid = (vendor: string, city: string, days: number, lines: WhatIfBid["lines"], more: Partial<WhatIfBid> = {}): WhatIfBid => ({ id: vendor + city, vendor, director: null, city, days, discount: 0, lines, ...more });

const bcn = bid("Bright Films", "Barcelona", 4, [line("crew", [d("Director", 1, 50000), d("Gaffer", 4, 600)]), line("travel", [d("Crew", 1, 20000)]), line("post_production", 30000)]);
const lis = bid("Salt Pictures", "Lisbon", 4, [line("crew", [d("Director", 1, 40000), d("Gaffer", 6, 500)]), line("travel", [d("Crew", 1, 28000)]), line("post_production", 25000)]);
const lju = bid("Halden", "Ljubljana", 4, [line("crew", [d("Director", 1, 80000), d("Gaffer", 5, 400)]), line("travel", [d("Crew", 1, 16000)]), line("post_production", 35000)]);
const of = (cols: ReturnType<typeof whatIfBids>, company: string) => cols.find((c) => c.company === company)!;

describe("what if: bids", () => {
  it("leaves bids as they are until something is asked", () => {
    const cols = whatIfBids([bcn, lis, lju], AS_BID);
    expect(cols.map((c) => c.after)).toEqual(cols.map((c) => c.before));
    expect(cols.every((c) => c.basis === "as_bid" && c.assumed === 0)).toBe(true);
    expect(of(cols, "Bright Films").after).toBe(102400);
  });

  it("takes the city's rates, keeps the bid's own quantities and what belongs to the company", () => {
    const c = of(whatIfBids([bcn, lis, lju], { ...AS_BID, city: "ljubljana" }), "Bright Films");
    // Director 50,000 and post 30,000 stay; gaffer 4 × 400; travel at Halden's figure.
    expect(c.after).toBe(50000 + 4 * 400 + 16000 + 30000);
    expect(c.lines.find((l) => l.label === "Gaffer")).toMatchObject({ how: "city", from: ["Halden"], assumed: false });
    expect(c.assumed).toBe(0);
  });

  it("does not change the bid already in that city", () => {
    const c = of(whatIfBids([bcn, lis, lju], { ...AS_BID, city: "Ljubljana" }), "Halden");
    expect(c.after).toBe(c.before);
    expect(c.basis).toBe("as_bid");
  });

  it("uses a company's own price for the city before anyone else's", () => {
    const option = bid("Bright Films · option Lisbon", "Lisbon", 4, [line("crew", [d("Director", 1, 50000), d("Gaffer", 4, 550)]), line("travel", [d("Crew", 1, 21000)]), line("post_production", 30000)]);
    const cols = whatIfBids([bcn, lis, lju, option], { ...AS_BID, city: "Lisbon" });
    expect(cols).toHaveLength(3);
    expect(of(cols, "Bright Films")).toMatchObject({ basis: "quoted", after: 103200, assumed: 0 });
    // Several bids in one city are averaged.
    expect(of(cols, "Halden").lines.find((l) => l.label === "Crew")).toMatchObject({ after: 24500, from: ["Salt Pictures", "Bright Films"] });
  });

  it("falls back to past jobs only for what this job's bids don't have, and names them", () => {
    const extra = bid("Bright Films", "Barcelona", 4, [line("equipment", [d("Crane", 1, 9000)]), line("travel", [d("Crew", 1, 20000)])]);
    const past = bid("Old Co", "Ljubljana", 4, [line("equipment", [d("Crane", 1, 7000)]), line("travel", [d("Crew", 1, 1)])], { past: { job: "KSKBPE26-501", year: "2026" } });
    const c = of(whatIfBids([extra, lju], { ...AS_BID, city: "Ljubljana" }, [past]), "Bright Films");
    expect(c.lines.find((l) => l.label === "Crane")).toMatchObject({ after: 7000, from: ["KSKBPE26-501, Old Co, 2026"], assumed: false });
    expect(c.lines.find((l) => l.label === "Crew")).toMatchObject({ after: 16000, from: ["Halden"] });
    // A past job never becomes a bidder.
    expect(whatIfBids([extra, lju], AS_BID, [past])).toHaveLength(2);
  });

  it("marks a line with no figure in the city as assumed and keeps it as bid", () => {
    const extra = bid("Bright Films", "Barcelona", 4, [line("equipment", [d("Crane", 1, 9000)])]);
    const c = of(whatIfBids([extra, lju], { ...AS_BID, city: "Ljubljana" }), "Bright Films");
    expect(c.lines[0]).toMatchObject({ after: 9000, how: "no_match", assumed: true });
    expect(c.assumed).toBe(9000);
  });

  it("changes only shoot costs with the days, as an assumption", () => {
    const c = of(whatIfBids([bcn], { ...AS_BID, days: 2 }), "Bright Films");
    expect(c.after).toBe(50000 + 1200 + 10000 + 30000);
    expect(c.assumed).toBe(11200);
  });

  it("marks a lump sum stretched to other days as assumed, a day rate not", () => {
    const short = bid("Halden", "Ljubljana", 2, [line("crew", [d("Gaffer", 2, 400)]), line("travel", [d("Crew", 1, 8000)])]);
    const c = of(whatIfBids([bcn, short], { ...AS_BID, city: "Ljubljana" }), "Bright Films");
    expect(c.lines.find((l) => l.label === "Gaffer")).toMatchObject({ after: 1600, assumed: false });
    expect(c.lines.find((l) => l.label === "Crew")).toMatchObject({ after: 16000, assumed: true });
  });

  it("lets the producer move a line in or out of the shoot costs", () => {
    const c = of(whatIfBids([bcn, lju], { ...AS_BID, city: "Ljubljana", overrides: { "travel|crew": false, "crew|director": true } }), "Bright Films");
    expect(c.after).toBe(80000 + 1600 + 20000 + 30000);
  });

  it("names gaps and fills them only when asked", () => {
    const thin = bid("Thin", "Lisbon", 4, [line("crew", [d("Gaffer", 4, 500)]), line("post_production", 0, "separate")]);
    expect(of(whatIfBids([bcn, lju, thin], AS_BID), "Thin").gaps).toEqual(["post_production", "travel"]);
    expect(of(whatIfBids([bcn, lju, thin], { ...AS_BID, fillGaps: true }), "Thin")).toMatchObject({ after: 2000 + 18000 + 32500, assumed: 50500 });
  });

  it("keeps the fee's share and takes the discount off", () => {
    const f = bid("Fee Films", "Barcelona", 4, [line("travel", [d("Crew", 1, 20000)]), line("production_fee", 2000)], { discount: 500 });
    const c = of(whatIfBids([f, lju], { ...AS_BID, city: "Ljubljana" }), "Fee Films");
    expect(c.before).toBe(21500);
    expect(c.after).toBe(16000 + 1600 - 500);
  });

  it("finds cities, companies and units", () => {
    expect(citiesIn([bcn, lis, lju]).map((c) => c.city)).toEqual(["Barcelona", "Lisbon", "Ljubljana"]);
    expect(companyOf("Halden & Rook · option Barcelona")).toBe("Halden & Rook");
    expect(companyOf("Smith-Jones Films")).toBe("Smith-Jones Films");
    expect(perUnit(40000, "hour", 4, 10)).toBe(1000);
    expect(perUnit(40000, "day", null, 10)).toBeNull();
  });
});
