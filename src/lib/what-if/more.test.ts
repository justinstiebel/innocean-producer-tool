import { describe, expect, it } from "vitest";
import { countriesOf, readTerms, whatIfUsage, type Right, type UsageScenario } from "./usage";
import { affected, coverFor, daysOf, workingDays } from "./team";
import { AS_IS, whatIfMargin, type MarginBase } from "./margin";
import { teamLoad, type PortfolioJob } from "@/lib/portfolio";

const right = (o: Partial<Right> = {}): Right => ({ id: "r", name: "Lead", kind: "actor", bidId: null, from: null, fee: 12000, media: ["tv", "online"], territories: "Germany, Austria, Switzerland", months: 12, endless: false, terms: null, ...o });
const u = (o: Partial<UsageScenario>): UsageScenario => ({ extraMonths: 0, countries: [], regionShare: 10, media: [], leaveOut: [], ...o });

describe("what if: usage", () => {
  it("reads one clear price from the renewal terms, and nothing else", () => {
    expect(readTerms("+12 months for 80% of the fee")).toEqual({ months: 12, share: 0.8 });
    expect(readTerms("2nd year: € 43,500")).toEqual({ months: 12, amount: 43500 });
    expect(readTerms("2. Jahr, 1 Jahr 9.800 EUR")).toEqual({ months: 12, amount: 9800 });
    expect(readTerms("80% plus 20% commission for 12 months")).toBeNull();
    expect(readTerms("on request")).toBeNull();
  });
  it("uses the agreed renewal price, and pro rata as an assumption", () => {
    expect(whatIfUsage([right({ terms: "+12 months for 80% of the fee" })], u({ extraMonths: 12 }))[0]).toMatchObject({ total: 9600, assumed: 0 });
    expect(whatIfUsage([right({ terms: "+12 months for 80% of the fee" })], u({ extraMonths: 6 }))[0]).toMatchObject({ total: 4800, assumed: 4800 });
    expect(whatIfUsage([right()], u({ extraMonths: 24 }))[0]).toMatchObject({ total: 24000, assumed: 24000 });
  });
  it("adds only what isn't covered", () => {
    expect(whatIfUsage([right()], u({ countries: ["France", "austria"] }))[0]).toMatchObject({ total: 4000, assumed: 4000 });
    expect(whatIfUsage([right({ territories: "Worldwide", media: ["all"], endless: true, months: null })], u({ countries: ["France"], media: ["cinema"], extraMonths: 12 }))[0].total).toBe(0);
    expect(whatIfUsage([right()], u({ media: ["cinema", "tv"] }))[0].total).toBe(6000);
  });
  it("knows what a region covers and doesn't split its fee per country", () => {
    const eu = right({ territories: "Europe" });
    expect(whatIfUsage([eu], u({ countries: ["France", "Czech Republic", "UK"] }))[0]).toMatchObject({ total: 0, assumed: 0 });
    expect(whatIfUsage([eu], u({ countries: ["France", "Korea"] }))[0]).toMatchObject({ total: 1200, byRegion: true });
    expect(whatIfUsage([right({ territories: "EU" })], u({ countries: ["Switzerland"], regionShare: 20 }))[0].total).toBe(2400);
  });
  it("says when there is no figure to work from", () => {
    expect(whatIfUsage([right({ fee: null })], u({ extraMonths: 12 }))[0].unknown).toBe("no fee recorded");
    expect(whatIfUsage([right()], u({ extraMonths: 12, leaveOut: ["r"] }))[0].total).toBe(0);
    expect(countriesOf("Germany, Austria and Switzerland")).toHaveLength(3);
  });
});

const pj = (id: string, producer: string, dates: [string, string, string?][]): PortfolioJob => ({ id, number: id, title: `Job ${id}`, client: null, status: "in_production", producers: [{ id: producer, name: producer }], health: "on_track", summary: null, items: [], daysQuiet: 0, dates: dates.map(([kind, a, b]) => ({ kind: kind as "shoot", title: kind, starts_at: `${a}T09:00:00Z`, ends_at: b ? `${b}T18:00:00Z` : null, all_day: true })) });

describe("what if: team", () => {
  const jobs = [pj("1", "Pia", [["meeting", "2027-01-05"], ["shoot", "2027-01-11", "2027-01-13"]]), pj("2", "Ben", [["shoot", "2027-01-12"]]), pj("3", "Ada", [["review", "2027-01-20"]])];
  const s = { away: "Pia", from: "2027-01-08", to: "2027-01-31" };
  it("finds the dates that need someone", () => {
    expect(affected(jobs[0], s).map((d) => d.kind)).toEqual(["shoot"]);
  });
  it("puts who is free first and names the clash", () => {
    const c = coverFor(jobs, "1", [{ id: "Cem", name: "Cem" }], s, "2027-01-04");
    expect(c.map((x) => x.name)).toEqual(["Cem", "Ada", "Ben"]);
    expect(c[2].clashes).toEqual([{ day: "2027-01-12", title: "shoot, Job 2", shoot: true }]);
    expect(c[2].after.tone).toBe("bad");
  });
  it("puts an all-day date on its own day, though it starts at midnight here", () => {
    const winter = pj("1", "Pia", [["shoot", "2027-02-11"]]);
    winter.dates[0] = { ...winter.dates[0], starts_at: "2027-02-10T23:00:00Z", ends_at: "2027-02-12T22:59:00Z" };
    expect(daysOf(winter.dates[0])).toEqual(["2027-02-11", "2027-02-12"]);
    expect(teamLoad([winter], "2027-02-01")[0].nextShoot).toBe("2027-02-11");
  });
  it("counts working days", () => expect(workingDays("2027-03-25", "2027-03-30")).toBe(2));
});

describe("what if: margin", () => {
  const base: MarginBase = {
    status: "awarded",
    clientPrice: 130000,
    vendors: [{ id: "a", name: "A", total: 100000, awarded: true }, { id: "b", name: "B", total: 90000, awarded: false }],
    lines: [{ label: "Markup", kind: "markup", amount: 10000, percent: 10 }, { label: "Producer", kind: "fee", amount: 5000, percent: null }, { label: "Travel", kind: "cost", amount: 3000, percent: null }],
    bookings: [],
  };
  it("matches the revenue page when nothing is changed", () => {
    expect(whatIfMargin(base, AS_IS)).toMatchObject({ total: 27000, savings: 12000, markups: 15000, priceAssumed: false, marginPercent: 20.8 });
  });
  it("keeps the agreed client price when the vendor gets cheaper", () => {
    expect(whatIfMargin(base, { ...AS_IS, vendorCut: 5 })).toMatchObject({ clientPrice: 130000, vendor: 95000, total: 32000 });
    expect(whatIfMargin(base, { ...AS_IS, vendor: "b" })).toMatchObject({ vendorName: "B", total: 37000 });
  });
  it("passes a new markup on to the client", () => {
    expect(whatIfMargin(base, { ...AS_IS, markup: 15 })).toMatchObject({ clientPrice: 135000, total: 32000 });
  });
  it("assumes cost plus when there is no client price, and says so", () => {
    expect(whatIfMargin({ ...base, clientPrice: null }, AS_IS)).toMatchObject({ clientPrice: 118000, total: 15000, priceAssumed: true });
    expect(whatIfMargin({ ...base, vendors: [] }, AS_IS)).toBeNull();
  });
});
