import { describe, expect, it } from "vitest";
import { headline, sortPortfolio, teamLoad, type PortfolioJob } from "./portfolio";
import type { CheckItem } from "./job-checks";

const item = (severity: CheckItem["severity"], title = "x"): CheckItem => ({ key: title, role: "producer", severity, area: "bids", title, detail: "", action: "", source: "rule" });
const job = (id: string, over: Partial<PortfolioJob> = {}): PortfolioJob => ({
  id,
  number: null,
  title: `Job ${id}`,
  client: null,
  status: "in_production",
  producers: [{ id: "p1", name: "Pia" }],
  health: "on_track",
  summary: null,
  items: [],
  dates: [],
  daysQuiet: 0,
  ...over,
});

describe("portfolio", () => {
  it("splits jobs into now, coming and running well", () => {
    const s = sortPortfolio([job("a", { items: [item("now")] }), job("b", { items: [item("soon")] }), job("c")], "2027-03-01");
    expect(s.now.map((j) => j.id)).toEqual(["a"]);
    expect(s.coming.map((c) => c.job.id)).toEqual(["b"]);
    expect(s.well.map((j) => j.id)).toEqual(["c"]);
  });

  it("finds two shoots on the same day for one producer", () => {
    const shoot = (d: string) => ({ kind: "shoot" as const, title: "Shoot", starts_at: `${d}T08:00:00Z`, ends_at: null, all_day: true });
    const loads = teamLoad([job("a", { dates: [shoot("2027-03-10")] }), job("b", { dates: [shoot("2027-03-10")] })], "2027-03-01");
    expect(loads[0].clashes).toHaveLength(1);
    expect(loads[0].tone).toBe("bad");
  });

  it("says who has room, and counts people without jobs", () => {
    const loads = teamLoad([job("a")], "2027-03-01", [{ id: "p2", name: "Max" }]);
    expect(loads.find((l) => l.name === "Max")?.verdict).toBe("Free: can take a job");
    expect(loads.find((l) => l.name === "Pia")?.tone).toBe("good");
  });

  it("flags a full producer", () => {
    const loads = teamLoad([job("a"), job("b"), job("c")], "2027-03-01");
    expect(loads[0].tone).toBe("warn");
  });

  it("writes a headline from the counts", () => {
    const s = sortPortfolio([job("a", { items: [item("now")] }), job("c")], "2027-03-01");
    expect(headline(s, [])).toBe("1 job needs you now, 1 running well.");
  });
});
