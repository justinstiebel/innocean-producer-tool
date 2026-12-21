import { describe, expect, it } from "vitest";
import { bookingMargin, freelanceFlags, revenueOf, summarise, type Booking, type RevenueJob } from "./revenue";

const booking = (over: Partial<Booking> = {}): Booking => ({
  id: "b",
  freelancer: "Fred",
  freelancerId: "f",
  jobId: "j",
  jobTitle: "Launch",
  startsOn: null,
  endsOn: null,
  daysSold: 10,
  daysWorked: null,
  buyRate: 700,
  sellRate: 850,
  ...over,
});
const job = (over: Partial<RevenueJob> = {}): RevenueJob => ({
  id: "j",
  number: null,
  title: "Launch",
  status: "in_production",
  producers: ["Pia"],
  clientPrice: 200000,
  vendorCost: 170000,
  lines: [{ kind: "markup", amount: 10000 }, { kind: "cost", amount: 5000 }],
  bookings: [booking()],
  month: "2027-03",
  ...over,
});

describe("revenue", () => {
  it("counts markups, savings and freelance margin without double counting", () => {
    const r = revenueOf(job());
    expect(r.markups).toBe(10000);
    expect(r.savings).toBe(15000); // 200k - 170k vendor - 5k pass-through - 10k markup
    expect(r.freelance).toBe(1500); // (850 - 700) x 10
    expect(r.total).toBe(26500);
    expect(r.booked).toBe(true);
  });

  it("skips savings without a client price, and says why", () => {
    const r = revenueOf(job({ clientPrice: null }));
    expect(r.savings).toBe(0);
    expect(r.note).toMatch(/client price/);
  });

  it("charges extra worked days at the buy rate against the margin", () => {
    expect(bookingMargin(booking({ daysWorked: 12 }))).toBe(8500 - 8400);
  });

  it("splits booked and expected, by month and producer", () => {
    const s = summarise([job(), job({ id: "k", status: "bidding", producers: ["Pia", "Max"], month: "2027-04" })]);
    expect(s.booked.total).toBe(26500);
    expect(s.expected.total).toBe(26500);
    expect(s.byMonth.map((m) => m.month)).toEqual(["2027-03", "2027-04"]);
    expect(s.byProducer.find((p) => p.name === "Max")?.expected).toBe(13250);
  });

  it("flags no margin, days over and team room", () => {
    const flags = freelanceFlags([booking({ sellRate: 700 }), booking({ daysWorked: 12 })], ["Anna"]);
    expect(flags.map((f) => f.tone)).toEqual(["bad", "warn", "warn"]);
    expect(flags[0].text).toMatch(/buy rate/);
  });
});
