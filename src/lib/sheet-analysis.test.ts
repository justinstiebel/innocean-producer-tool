import { describe, expect, it } from "vitest";
import { baseColumn, baseFor, difference, inView, outliers, shareAt, valueAt, withEarlier } from "./sheet-analysis";
import { sheetColumn, type SheetRow } from "./sheet";

const row = (category: SheetRow["category"], amount: number, detail: [string, number][] = [], status: SheetRow["line_status"] = "quoted"): SheetRow => ({
  category, amount_net: amount, note: null, line_status: status,
  detail: detail.length ? detail.map(([sub, rate]) => ({ label: `line ${sub}`, qty: 1, rate, sub })) : null,
});
const col = (id: string, rows: SheetRow[], city = "Lisbon") =>
  sheetColumn({ id, vendor: `Vendor ${id}`, director: null, shoot_days: 2, shoot_city: city, shoot_country: null, discount_net: null, weather_day_net: null }, rows);

const a = col("a", [row("crew", 100_000, [["a", 60_000], ["d", 40_000]]), row("insurance", 10_000)], "Barcelona");
const b = col("b", [row("crew", 110_000, [["a", 62_000], ["d", 48_000]]), row("insurance", 10_500)]);
const c = col("c", [row("crew", 140_000, [["a", 61_000], ["d", 79_000]]), row("insurance", 0, [], "excluded")]);
const all = [a, b, c];

describe("figures and shares", () => {
  it("reads sections, lettered rows and totals", () => {
    expect(valueAt(a, "crew")).toBe(100_000);
    expect(valueAt(a, "crew:d")).toBe(40_000);
    expect(valueAt(a, "crew:b")).toBe(0);
    expect(valueAt(a, "final", () => 5_000)).toBe(115_000);
    expect(valueAt(c, "insurance")).toBeNull();
    expect(shareAt(a, "crew")).toBeCloseTo(100 / 110);
  });
  it("adds up picked sections, without what isn't included", () => {
    expect(valueAt(c, "sum:crew,insurance")).toBe(140_000);
    expect(baseFor({ kind: "lowest" }, "sum:crew,insurance", c, all, all)).toBe(110_000);
  });
  it("doesn't take a missing breakdown for zero", () => {
    expect(valueAt(col("x", [row("crew", 50_000)]), "crew:a")).toBeNull();
  });
});

describe("what to compare to", () => {
  it("average and lowest count only bids that give a figure", () => {
    expect(baseFor({ kind: "average" }, "insurance", a, all, all)).toBe(10_250);
    expect(baseFor({ kind: "lowest" }, "crew", a, all, all)).toBe(100_000);
    expect(baseColumn({ kind: "average" }, "crew:d", all)).toBeCloseTo(55_666.67);
  });
  it("another bid is not compared to itself, and may be out of view", () => {
    expect(baseFor({ kind: "bid", id: "a" }, "crew", b, [b], all)).toBe(100_000);
    expect(baseFor({ kind: "bid", id: "a" }, "crew", a, all, all)).toBeNull();
  });
  it("the budget is exact in the end and split by average shares above", () => {
    const base = { kind: "budget", amount: 120_000 } as const;
    const extras = () => 20_000;
    expect(baseFor(base, "final", a, all, all, extras)).toBe(120_000);
    expect(baseFor(base, "total", a, all, all, extras)).toBe(100_000);
    const crew = baseFor(base, "crew", a, [a], all, extras)!;
    expect(crew).toBeCloseTo((100 / 110) * 100_000);
  });
  it("differences: percent of the baseline, none when there was nothing", () => {
    expect(difference(110, 100)).toEqual({ abs: 10, pct: 0.1 });
    expect(difference(50, 0)).toEqual({ abs: 50, pct: null });
    expect(difference(null, 5)).toBeNull();
  });
});

describe("outliers", () => {
  it("finds the lettered row that is off, held against the middle bid", () => {
    const [first] = outliers(all, all, { kind: "none" }, 0.25);
    expect(first).toMatchObject({ key: "crew:d", no: "3d", id: "c", kind: "high", base: 48_000, abs: 31_000 });
  });
  it("against the average, the list and the cells give the same difference", () => {
    const found = outliers(all, all, { kind: "average" }, 0.25).find((o) => o.key === "crew:d")!;
    expect(found.abs).toBe(difference(79_000, baseFor({ kind: "average" }, "crew:d", c, all, all))!.abs);
  });
  it("names a cost the others have and this bid leaves out", () => {
    expect(outliers(all, all, { kind: "none" }, 0.25)).toContainEqual(expect.objectContaining({ key: "insurance", id: "c", kind: "missing", base: 10_250 }));
  });
  it("leaves out small sums, however large the percentage", () => {
    const small = all.map((x, i) => ({ ...x, cells: { ...x.cells, travel: { amount: i === 0 ? 300 : 100, status: "quoted" as const, note: null, subs: {}, lines: {} } } }));
    expect(outliers(small, small, { kind: "none" }, 0.25).some((o) => o.category === "travel")).toBe(false);
  });
  it("falls back to the section when one bid gives only its total", () => {
    const x = col("x", [row("crew", 200_000)]);
    const found = outliers([a, b, x], [a, b, x], { kind: "none" }, 0.25).filter((o) => o.category === "crew");
    expect(found.map((o) => [o.key, o.id])).toEqual([["crew", "x"]]);
  });
  it("between two bids names each gap once", () => {
    const found = outliers([a, c], all, { kind: "none" }, 0.25).filter((o) => o.key === "crew:d");
    expect(found.map((o) => o.id)).toEqual(["c"]);
  });
  it("follows the chosen categories", () => {
    expect(outliers(all, all, { kind: "none" }, 0.25, { categories: ["insurance"] }).every((o) => o.category === "insurance")).toBe(true);
  });
});

describe("versions and filters", () => {
  const v1 = { ...col("b", [row("crew", 90_000, [["a", 62_000], ["d", 28_000]]), row("insurance", 10_500)]), version: 1 };
  const v2 = { ...v1, version: 2 };
  const now = withEarlier({ ...b, version: 3 }, [v1, v2]);
  it("compares with the version just before, and lists what changed", () => {
    expect(now.earlier!.map((e) => e.version)).toEqual([2, 1]);
    expect(baseFor({ kind: "previous" }, "crew", now, [now], [now])).toBe(90_000);
    expect(baseFor({ kind: "previous" }, "crew", now.earlier![1], [now], [now])).toBeNull();
    expect(outliers([now], [now], { kind: "previous" }, 0.1).map((o) => [o.key, o.abs])).toEqual([["crew:d", 20_000]]);
  });
  it("an earlier version is no peer of its own bid", () => {
    const shown = [now, now.earlier![0]];
    expect(outliers(shown, shown, { kind: "none" }, 0.1)).toEqual([]);
  });
  it("shows picked cities and picked earlier versions", () => {
    const cols = [a, now, c];
    expect(inView(cols, { hidden: [], cities: ["Lisbon"], versions: [] }).map((x) => x.id)).toEqual(["b", "c"]);
    expect(inView(cols, { hidden: ["c"], cities: [], versions: ["b:v2"] }).map((x) => x.id)).toEqual(["a", "b", "b:v2"]);
  });
});
