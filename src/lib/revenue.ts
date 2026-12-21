import type { JobStatus } from "@/lib/database.types";

// Department revenue, from three sources:
// - markups and fees: the agency's own lines marked markup or fee;
// - savings: what the client pays beyond vendor cost, pass-through agency
//   costs and those lines (negative when a job costs more than it earns);
// - freelance margin: day rate sold minus day rate bought.
// Booked = approved jobs onwards; expected = jobs still in brief or bidding.

export type AgencyLineKind = "markup" | "fee" | "cost";
export const AGENCY_LINE_LABELS: Record<AgencyLineKind, string> = { markup: "Markup", fee: "Agency fee", cost: "Pass-through cost" };

export type Booking = {
  id: string;
  freelancer: string;
  freelancerId: string;
  jobId: string;
  jobTitle: string;
  startsOn: string | null;
  endsOn: string | null;
  daysSold: number;
  daysWorked: number | null;
  buyRate: number;
  sellRate: number;
};

export type RevenueJob = {
  id: string;
  number: string | null;
  title: string;
  status: JobStatus;
  producers: string[];
  clientPrice: number | null;
  vendorCost: number | null; // awarded bid with follow-ups; while bidding, the cheapest bid
  lines: { kind: AgencyLineKind; amount: number }[];
  bookings: Booking[];
  month: string; // YYYY-MM the money lands (delivery, else when the job started)
};

export type JobRevenue = { markups: number; savings: number; freelance: number; total: number; booked: boolean; note: string | null };

const BOOKED: JobStatus[] = ["awarded", "in_production", "delivered", "closed"];
const r2 = (n: number) => Math.round(n * 100) / 100;

export function bookingMargin(b: Booking): number {
  return r2(b.sellRate * b.daysSold - b.buyRate * (b.daysWorked ?? b.daysSold));
}

export function revenueOf(j: RevenueJob): JobRevenue {
  const markups = j.lines.filter((l) => l.kind !== "cost").reduce((a, l) => a + l.amount, 0);
  const pass = j.lines.filter((l) => l.kind === "cost").reduce((a, l) => a + l.amount, 0);
  let savings = 0;
  let note: string | null = null;
  if (j.clientPrice == null) note = "No client price yet, so savings can't be counted.";
  else if (j.vendorCost == null) note = "No bid yet, so savings can't be counted.";
  else savings = j.clientPrice - j.vendorCost - pass - markups;
  const freelance = j.bookings.reduce((a, b) => a + bookingMargin(b), 0);
  return { markups: r2(markups), savings: r2(savings), freelance: r2(freelance), total: r2(markups + savings + freelance), booked: BOOKED.includes(j.status), note };
}

export type Totals = { markups: number; savings: number; freelance: number; total: number };
const zero = (): Totals => ({ markups: 0, savings: 0, freelance: 0, total: 0 });
const add = (t: Totals, r: Totals, share = 1) => {
  t.markups = r2(t.markups + r.markups * share);
  t.savings = r2(t.savings + r.savings * share);
  t.freelance = r2(t.freelance + r.freelance * share);
  t.total = r2(t.total + r.total * share);
};

export type Summary = {
  booked: Totals;
  expected: Totals;
  byMonth: { month: string; booked: number; expected: number }[];
  byProducer: { name: string; booked: number; expected: number; jobs: number }[];
};

export function summarise(jobs: RevenueJob[]): Summary {
  const booked = zero();
  const expected = zero();
  const months = new Map<string, { booked: number; expected: number }>();
  const producers = new Map<string, { booked: number; expected: number; jobs: number }>();
  for (const j of jobs) {
    const r = revenueOf(j);
    add(r.booked ? booked : expected, r);
    const m = months.get(j.month) ?? { booked: 0, expected: 0 };
    if (r.booked) m.booked = r2(m.booked + r.total);
    else m.expected = r2(m.expected + r.total);
    months.set(j.month, m);
    const names = j.producers.length ? j.producers : ["No producer"];
    for (const n of names) {
      const p = producers.get(n) ?? { booked: 0, expected: 0, jobs: 0 };
      // Shared jobs are split evenly between their producers.
      if (r.booked) p.booked = r2(p.booked + r.total / names.length);
      else p.expected = r2(p.expected + r.total / names.length);
      p.jobs += 1;
      producers.set(n, p);
    }
  }
  return {
    booked,
    expected,
    byMonth: [...months].map(([month, v]) => ({ month, ...v })).sort((a, b) => a.month.localeCompare(b.month)),
    byProducer: [...producers].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.booked + b.expected - (a.booked + a.expected)),
  };
}

export type RevenueFlag = { tone: "bad" | "warn"; text: string; jobId?: string };

// What the Head of Production should know about freelancers. Fixed rules;
// the assistant never sets rates or markups.
export function freelanceFlags(bookings: Booking[], staffWithRoom: string[]): RevenueFlag[] {
  const flags: RevenueFlag[] = [];
  for (const b of bookings) {
    if (b.sellRate <= b.buyRate) {
      flags.push({
        tone: "bad",
        jobId: b.jobId,
        text: b.sellRate === b.buyRate ? `${b.freelancer} on ${b.jobTitle} is sold at the buy rate: no margin.` : `${b.freelancer} on ${b.jobTitle} is sold below the buy rate.`,
      });
    }
    if (b.daysWorked != null && b.daysWorked > b.daysSold) {
      const over = r2(b.daysWorked - b.daysSold);
      flags.push({ tone: "warn", jobId: b.jobId, text: `${b.freelancer} on ${b.jobTitle} has worked ${b.daysWorked} days, ${over} more than sold. Bill the extra days or agree them with the client.` });
    }
  }
  if (staffWithRoom.length && bookings.some((b) => b.daysWorked == null)) {
    flags.push({ tone: "warn", text: `${staffWithRoom.join(", ")} ${staffWithRoom.length === 1 ? "has" : "have"} room while freelancers are booked. Check whether a booking could go to the team.` });
  }
  return flags;
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}
