import { bidLinesOf, compareBids, foldFollowUps, type BidInput } from "@/lib/costs";
import { formatMoney } from "@/lib/domain";
import { daysLeft } from "@/lib/buyouts";
import type { RuleInput } from "@/lib/job-checks";
import type {
  AgencyCostRow,
  BidLineRow,
  BidRow,
  BriefRow,
  BuyoutProposalRow,
  BuyoutRow,
  JobMemberRow,
  JobRow,
  TimingRow,
  TreatmentRow,
} from "@/lib/database.types";

// One job's rows, as read with the signed-in person's rights. Shared by the
// job page (one job) and the Head of Production overview (every job).
export type JobRows = {
  job: JobRow;
  members: JobMemberRow[];
  briefs: BriefRow[]; // newest version first
  bids: BidRow[];
  lines: BidLineRow[];
  costs: AgencyCostRow[];
  treatments: TreatmentRow[];
  timings: TimingRow[];
  buyouts: BuyoutRow[];
  proposals: BuyoutProposalRow[]; // open ones only
  lastActivityAt: string;
};

export function costsOf(r: JobRows) {
  const folded = foldFollowUps(r.bids, r.lines);
  const inputs: BidInput[] = folded.bids.map((b) => ({
    id: b.id,
    vendor: b.vendor,
    status: b.status,
    ...bidLinesOf(folded.lines.filter((l) => l.bid_id === b.id)),
    discount: b.discount_net == null ? null : Number(b.discount_net),
  }));
  const cmp = compareBids(inputs, { budgetTarget: r.job.budget_target_net });
  const basis = cmp.bids.find((s) => s.status === "awarded") ?? null;
  // A vendor's own lines (their buyouts) count once that vendor is awarded.
  const agency = r.costs.filter((c) => !c.bid_id || c.bid_id === basis?.id).reduce((a, c) => a + Number(c.amount_net), 0);
  const currentCost = basis ? Math.round((basis.total + agency) * 100) / 100 : null;
  return { folded, cmp, agency, basis, currentCost };
}

export function rulesFor(r: JobRows, today: string, canSeeCosts: boolean, now = Date.now()): RuleInput {
  const { cmp, basis, currentCost } = costsOf(r);
  const latest = (k: BriefRow["kind"]) => r.briefs.find((b) => b.kind === k) ?? null;
  const prodBrief = latest("production_brief");
  const firstBidAt = r.bids.filter((b) => b.status !== "invited").map((b) => b.created_at).sort()[0];
  const rules: RuleInput = {
    today,
    status: r.job.status,
    budget: r.job.budget_target_net,
    currentCost,
    awarded: Boolean(basis),
    mainBids: cmp.bids.map((s) => ({ vendor: s.vendor, status: s.status, total: s.total, hasFile: Boolean(r.bids.find((b) => b.id === s.id)?.file_id), nda: Boolean(r.bids.find((b) => b.id === s.id)?.nda_signed_on) })),
    bidMode: r.job.bidding_mode,
    briefs: {
      creative: Boolean(latest("creative_brief")),
      production: Boolean(prodBrief),
      productionChangedAfterBids: Boolean(prodBrief && firstBidAt && prodBrief.version > 1 && prodBrief.created_at > firstBidAt),
    },
    treatments: r.treatments.map((t) => ({ vendor: t.vendor, summarised: Boolean(t.summary) })),
    timings: r.timings.map((t) => ({ kind: t.kind, title: t.title, starts_at: t.starts_at, ends_at: t.ends_at, location: t.location, notes: t.notes })),
    buyoutsToCheck: r.proposals.length,
    buyoutsEnding: r.buyouts
      .filter((b) => b.ends_on)
      .map((b) => ({ name: b.name, ends_on: b.ends_on!, daysLeft: daysLeft(b.ends_on, today) ?? 9999 })),
    producers: r.members.filter((m) => m.role === "producer").length,
    daysQuiet: Math.floor((now - Date.parse(r.lastActivityAt)) / 86_400_000),
    formatMoney: (n) => formatMoney(n, r.job.currency),
  };
  if (!canSeeCosts) {
    rules.mainBids = [];
    rules.currentCost = null;
  }
  return rules;
}
