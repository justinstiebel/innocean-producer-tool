// What if the markup, the client price or the vendor were different? The
// department's margin on one job, with the same sums as Management › Revenue.

import { revenueOf, type AgencyLineKind, type Booking, type JobRevenue } from "@/lib/revenue";
import type { JobStatus } from "@/lib/database.types";

export type MarginBase = {
  status: JobStatus;
  clientPrice: number | null;
  vendors: { id: string; name: string; total: number; awarded: boolean }[];
  lines: { label: string; kind: AgencyLineKind; amount: number; percent: number | null; bidId?: string | null }[]; // bidId: one vendor's own line
  bookings: Booking[];
};

export type MarginScenario = {
  vendor: string | null; // null: the one on the job
  vendorCut: number; // percent negotiated off the vendor's price
  markup: number | null; // percent of the vendor's price; null: as it is
  price: number | null; // client price; null: as it is
};

export const AS_IS: MarginScenario = { vendor: null, vendorCut: 0, markup: null, price: null };

export type MarginResult = JobRevenue & {
  vendor: number;
  vendorName: string | null;
  pass: number;
  clientPrice: number;
  markupPercent: number;
  marginPercent: number | null;
  // No client price on the job: assumed to be cost plus the agency's lines.
  priceAssumed: boolean;
};

const cents = (n: number) => Math.round(n * 100) / 100;

export function whatIfMargin(base: MarginBase, s: MarginScenario): MarginResult | null {
  const live = [...base.vendors].sort((a, b) => a.total - b.total);
  const own = live.find((v) => v.awarded) ?? live[0];
  if (!own) return null;
  const picked = live.find((v) => v.id === s.vendor) ?? own;
  const vendor = cents(picked.total * (1 - s.vendorCut / 100));

  // Lines set as a percentage of production follow the vendor's price.
  const linesAt = (production: number, bidId: string) => base.lines.filter((l) => !l.bidId || l.bidId === bidId).map((l) => ({ kind: l.kind, amount: l.percent == null ? l.amount : cents((production * l.percent) / 100) }));
  const sum = (ls: { kind: AgencyLineKind; amount: number }[], kinds: AgencyLineKind[]) => ls.filter((l) => kinds.includes(l.kind)).reduce((a, l) => a + l.amount, 0);

  const start = linesAt(own.total, own.id);
  let lines = linesAt(vendor, picked.id);
  if (s.markup != null) lines = [...lines.filter((l) => l.kind !== "markup"), { kind: "markup" as const, amount: cents((vendor * s.markup) / 100) }];
  const markup = sum(lines, ["markup"]);
  const pass = sum(lines, ["cost"]);

  // An agreed client price holds when the vendor changes; a new markup is
  // added to it. Without one, the client pays cost plus the agency's lines.
  const priceAssumed = s.price == null && base.clientPrice == null;
  const price =
    s.price ?? (base.clientPrice != null ? base.clientPrice + (s.markup != null ? markup - sum(start, ["markup"]) : 0) : vendor + pass + sum(lines, ["markup", "fee"]));

  const r = revenueOf({ id: "", number: null, title: "", status: base.status, producers: [], clientPrice: cents(price), vendorCost: vendor, lines, bookings: base.bookings, month: "" });
  return {
    ...r,
    vendor,
    vendorName: picked.name,
    pass: cents(pass),
    clientPrice: cents(price),
    markupPercent: vendor ? Math.round((markup / vendor) * 1000) / 10 : 0,
    marginPercent: price > 0 ? Math.round((r.total / price) * 1000) / 10 : null,
    priceAssumed,
  };
}
