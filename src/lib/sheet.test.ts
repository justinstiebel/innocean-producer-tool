import { describe, expect, it } from "vitest";
import { COST_CATEGORIES, bidLinesOf, compareBids, foldFollowUps } from "./costs";
import { SHEET_SECTIONS, additionalCosts, agencyFor, sheetColumn, sheetOrder, splitSections, subOf, type SheetRow } from "./sheet";

const row = (category: SheetRow["category"], amount_net: number, detail: SheetRow["detail"] = null, line_status: SheetRow["line_status"] = "quoted"): SheetRow => ({ category, amount_net, detail, line_status, note: null });
const d = (label: string, rate: number, extra: object = {}) => ({ label, qty: 1, rate, ...extra });
const bid = { id: "b", vendor: "Test Films", director: "T. Director", shoot_days: 4, shoot_city: "Lisbon", shoot_country: "Portugal", shoot_dates: "11 to 14 Feb", discount_net: 100, weather_day_net: null };

describe("the triple bid sheet", () => {
  it("has 14 numbered cost sections, each a category of its own", () => {
    expect(SHEET_SECTIONS.map((s) => s.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(new Set(COST_CATEGORIES).size).toBe(16);
  });

  it("works out rows 15 to 18", () => {
    const c = sheetColumn(bid, [row("crew", 1000), row("travel", 500), row("production_fee", 150), row("insurance", 0, null, "separate")]);
    expect([c.costs, c.markup, c.markupPct, c.discount, c.total]).toEqual([1500, 150, 0.1, 100, 1550]);
    expect(c.cells.insurance?.status).toBe("separate");
    expect(c.facts.location).toBe("Lisbon (11 to 14 Feb)");
  });

  it("puts lines on their lettered rows by name, and by letter where one is set", () => {
    expect(["Director", "Production", "Director's crew", "Camera crew", "Electricians and grips", "Make-up", "Miscellaneous"].map((label) => subOf("crew", { label }))).toEqual(["a", "b", "c", "d", "f", "g", "h"]);
    expect(["Camera", "Grip", "Lighting", "Miscellaneous and drone", "Transports"].map((label) => subOf("equipment", { label }))).toEqual(["a", "b", "c", "e", "f"]);
    expect(["Actors and extras", "Buyout actors and extras", "Miscellaneous (precision driver)", "Voice artists"].map((label) => subOf("talent", { label }))).toEqual(["a", "b", "c", "d"]);
    expect(subOf("crew", { label: "Director", sub: "h" })).toBe("h");
    expect(subOf("insurance", { label: "Insurance" })).toBeNull();
  });

  it("moves studio, stock and animation lines of older bids to their own rows and keeps the total", () => {
    const old = [
      row("studio_location", 900, [d("Studio: Personnel", 100), d("Location: Material", 800)]),
      row("other", 60, [d("Stock, processing, drives", 20), d("Animation: Animation", 10), d("Sundries", 30)]),
    ];
    const now = splitSections(old);
    expect(Object.fromEntries(now.map((r) => [r.category, r.amount_net]))).toEqual({ studio: 100, studio_location: 800, stock: 20, animation: 10, other: 30 });
    expect(sheetColumn({ ...bid, discount_net: null }, old).total).toBe(960);
    expect(compareBids([{ id: "b", vendor: "x", status: "received", ...bidLinesOf(old) }]).bids[0].total).toBe(960);
    // Already on their own rows: nothing moves twice.
    expect(splitSections(now)).toEqual(now);
  });

  it("adds a follow-up's lines to the main bid", () => {
    const bids = [{ id: "m", status: "received", kind: "main" }, { id: "f", status: "received", kind: "follow_up", follows_bid_id: "m" }];
    const { lines } = foldFollowUps(bids, [{ bid_id: "m", ...row("crew", 100, [d("Director", 100)]) }, { bid_id: "f", ...row("crew", 40) }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amount_net: 140, detail: [{ label: "Director" }, { label: "Not broken down", rate: 40 }] });
  });

  it("lists the agency's costs under every vendor, fee and markup as one row for the client", () => {
    const costs = [{ label: "Car transport", amount_net: 10, kind: "cost" as const }, { label: "Agency fee", amount_net: 5, kind: "fee" as const }, { label: "Markup", amount_net: 3, kind: "markup" as const }];
    expect(additionalCosts(costs, ["a", "b"], { foldFee: true })).toEqual([
      { label: "Car transport", amounts: { a: 10, b: 10 } },
      { label: "Agency fee and markup", amounts: { a: 8, b: 8 } },
    ]);
  });

  it("adds a vendor's own lines to that vendor only, same names on one row", () => {
    const costs = [
      { label: "Car transport", amount_net: 10, kind: "cost" as const, bid_id: null },
      { label: "Buyout principals", amount_net: 7, kind: "cost" as const, bid_id: "a" },
      { label: "Buyout principals", amount_net: 9, kind: "cost" as const, bid_id: "b" },
      { label: "Music usage", amount_net: 4, kind: "cost" as const, bid_id: "b" },
      { label: "Other job's bid", amount_net: 99, kind: "cost" as const, bid_id: "zz" },
    ];
    expect(additionalCosts(costs, ["a", "b"])).toEqual([
      { label: "Car transport", amounts: { a: 10, b: 10 } },
      { label: "Buyout principals", amounts: { a: 7, b: 9 } },
      { label: "Music usage", amounts: { a: 0, b: 4 } },
    ]);
    expect(agencyFor(costs, "b")).toBe(23);
    expect(agencyFor(costs, "a")).toBe(17);
    expect(agencyFor(costs, null)).toBe(10);
  });

  it("shows a vendor's second city after all main bids", () => {
    const b = (vendor: string, created_at: string) => ({ vendor, created_at });
    expect(sheetOrder([b("A · option Lisbon", "1"), b("C", "3"), b("A", "2")]).map((x) => x.vendor)).toEqual(["A", "C", "A · option Lisbon"]);
  });
});
