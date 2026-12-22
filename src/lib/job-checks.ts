import { z } from "zod";
import type { JobStatus, TimingKind } from "@/lib/database.types";
import { localDay } from "@/lib/timings";

// The producer's read of a job: a short list of things that need a decision,
// each from one of three angles (producer, cost controller, production
// architect), with how soon it bites. Fixed rules catch the predictable
// things; the assistant adds what only reading the documents can find.
// Rules decide health; the assistant only writes words.

export type Role = "producer" | "cost" | "architect";
export type Severity = "now" | "soon" | "later";
export type Area = "brief" | "bids" | "treatments" | "timings" | "buyouts" | "team" | "cost" | "client";

export type CheckItem = {
  key: string;
  role: Role;
  severity: Severity;
  area: Area;
  title: string;
  detail: string;
  action: string;
  source: "rule" | "ai";
};

export const ROLE_LABELS: Record<Role, string> = { producer: "Producer", cost: "Cost control", architect: "Production architect" };
export const SEVERITY_LABELS: Record<Severity, string> = { now: "Needs you now", soon: "Within two weeks", later: "Coming down the road" };
export const AREA_PATHS: Record<Area, string> = {
  brief: "briefs",
  bids: "bids",
  treatments: "treatments",
  timings: "timings",
  buyouts: "buyouts",
  team: "team",
  cost: "bids#bottom-line",
  client: "client",
};

const DAY = 86_400_000;

// A short, stable id for an issue. When the issue changes, so does its
// fingerprint, and a dismissed nudge comes back.
export function fingerprint(item: Pick<CheckItem, "key" | "title" | "detail">): string {
  const s = `${item.key}|${item.title}|${item.detail}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return `${item.key.slice(0, 40)}:${h1.toString(36)}${h2.toString(36)}`.slice(0, 64);
}

export type RuleInput = {
  today: string; // YYYY-MM-DD, Berlin
  status: JobStatus;
  budget: number | null;
  currentCost: number | null; // awarded (or lowest) bid + follow-ups + agency costs
  awarded: boolean;
  mainBids: { vendor: string; status: string; total: number; hasFile: boolean; nda?: boolean }[];
  bidMode: "single" | "double" | "triple";
  briefs: { creative: boolean; production: boolean; productionChangedAfterBids: boolean };
  treatments: { vendor: string; summarised: boolean }[];
  timings: { kind: TimingKind; title: string; starts_at: string; ends_at: string | null; location: string | null; notes: string | null }[];
  buyoutsToCheck: number;
  buyoutsEnding: { name: string; ends_on: string; daysLeft: number }[];
  producers: number;
  daysQuiet: number | null;
  formatMoney: (n: number) => string;
};

const dayOf = (iso: string) => (iso.length > 10 ? localDay(iso) : iso);
const days = (fromIso: string, toIso: string) => Math.round((Date.parse(dayOf(toIso)) - Date.parse(dayOf(fromIso))) / DAY);
const WEATHER = /weather|wetter|standby|stand-by|backup|back-up|ausweich|reserve|rain ?day|cover set/i;
const EXTERIOR = /\b(ext|exterior|outdoor|outside|road|beach|coast|street|mountain|forest|field|aussen|außen|draußen|location)\b/i;

const sev = (daysAway: number): Severity => (daysAway <= 7 ? "now" : daysAway <= 14 ? "soon" : "later");

export function ruleChecks(j: RuleInput): CheckItem[] {
  const items: CheckItem[] = [];
  const add = (i: Omit<CheckItem, "source">) => items.push({ ...i, source: "rule" });
  const active = j.status !== "closed";
  if (!active) return items;

  if (j.producers === 0) {
    add({ key: "no-producer", role: "producer", severity: "now", area: "team", title: "No producer on the job", detail: "Nobody owns this job day to day.", action: "Add a producer to the team." });
  }

  if (j.status === "briefing" || j.status === "bidding") {
    if (!j.briefs.creative) add({ key: "brief-creative", role: "producer", severity: j.status === "bidding" ? "now" : "soon", area: "brief", title: "No agency creative brief", detail: "Bids and treatments can't be checked against the idea without it.", action: "Upload the creative brief." });
    if (!j.briefs.production) add({ key: "brief-production", role: "architect", severity: j.status === "bidding" ? "now" : "soon", area: "brief", title: "No production brief", detail: "Vendors need the same production brief, or the bids won't compare.", action: "Upload the production brief before bids go out." });
  }
  if (j.briefs.productionChangedAfterBids) {
    add({ key: "brief-changed", role: "architect", severity: "now", area: "bids", title: "Production brief changed after bids came in", detail: "Some bids answer an older version of the brief.", action: "Send the new version to the bidders and ask what changes." });
  }

  const live = j.mainBids.filter((b) => b.status !== "declined" && b.status !== "invited");
  const wanted = j.bidMode === "triple" ? 3 : j.bidMode === "double" ? 2 : 1;
  if (j.status === "bidding" && live.length < wanted) {
    add({ key: "bids-missing", role: "producer", severity: live.length === 0 ? "now" : "soon", area: "bids", title: `${live.length} of ${wanted} bids in`, detail: live.length ? `Waiting on ${wanted - live.length} more to compare fairly.` : "No bids yet.", action: "Chase the outstanding production companies." });
  }
  // Nothing about the job goes to a production company before its NDA is signed.
  const noNda = j.mainBids.filter((b) => b.status !== "declined" && b.nda === false);
  if (noNda.length && (j.status === "briefing" || j.status === "bidding")) {
    add({ key: "nda", role: "producer", severity: "soon", area: "bids", title: `NDA not signed: ${noNda.map((b) => b.vendor).join(", ")}`, detail: "Nothing about the job goes to a production company before its NDA is signed.", action: "Send the NDA and mark it signed on the bid." });
  }
  const noFile = live.filter((b) => !b.hasFile);
  if (noFile.length) add({ key: "bids-nofile", role: "cost", severity: "later", area: "bids", title: `${noFile.map((b) => b.vendor).join(", ")}: no bid document`, detail: "The figures can't be checked against the source, and buyouts can't be read from it.", action: "Upload the bid document." });
  if ((j.status === "awarded" || j.status === "in_production") && !j.awarded) {
    add({ key: "no-award", role: "cost", severity: "now", area: "bids", title: "No bid marked as approved", detail: "The bottom line and client view are guessing which bid counts.", action: "Mark the approved bid as awarded." });
  }
  if (j.budget != null && j.currentCost != null && j.currentCost > j.budget) {
    // Over budget while bids are still coming in is normal flow, not a
    // crisis: one high vendor is that vendor; all high means the benchmark
    // has to move (Justin, 2026-12-22).
    const stillBidding = j.status === "briefing" || (j.status === "bidding" && live.length < wanted);
    add(
      stillBidding
        ? { key: "over-budget", role: "cost", severity: "soon", area: "cost", title: `First bids ${j.formatMoney(j.currentCost - j.budget)} over budget`, detail: `Current cost ${j.formatMoney(j.currentCost)} against ${j.formatMoney(j.budget)}. Normal at this stage: wait for the other bids. If only one vendor is high, it's that vendor; if all are, the benchmark has to move.`, action: "Wait for the rest, then compare." }
        : { key: "over-budget", role: "cost", severity: "now", area: "cost", title: `${j.formatMoney(j.currentCost - j.budget)} over budget`, detail: `Current cost ${j.formatMoney(j.currentCost)} against ${j.formatMoney(j.budget)}.`, action: "Find the saving, move the benchmark, or get the client's OK on the overage." },
    );
  } else if (j.budget != null && j.currentCost != null && j.currentCost > j.budget * 0.95) {
    add({ key: "near-budget", role: "cost", severity: "soon", area: "cost", title: "Within 5 % of budget", detail: `${j.formatMoney(j.budget - j.currentCost)} left before the budget is used up; contingency is thin.`, action: "Hold any add-ons until they're approved." });
  }

  const unsummarised = j.treatments.filter((t) => !t.summarised);
  if (j.status === "bidding" && unsummarised.length) {
    add({ key: "treatments", role: "producer", severity: "later", area: "treatments", title: `${unsummarised.length} treatment${unsummarised.length === 1 ? "" : "s"} without a summary`, detail: "The client view shows only summarised treatments.", action: "Summarise them." });
  }

  // Timings: shoot days, weather cover, delivery.
  const upcoming = j.timings.filter((t) => dayOf(t.starts_at) >= j.today).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const shoots = upcoming.filter((t) => t.kind === "shoot");
  const covers = j.timings.filter((t) => WEATHER.test(`${t.title} ${t.notes ?? ""}`));
  for (const s of shoots) {
    const text = `${s.title} ${s.location ?? ""} ${s.notes ?? ""}`;
    if (!EXTERIOR.test(text) || WEATHER.test(text)) continue;
    const covered = covers.some((c) => Math.abs(days(s.starts_at, c.starts_at)) <= 7);
    if (!covered) {
      const away = days(j.today, s.starts_at);
      add({ key: `weather-${dayOf(s.starts_at)}`, role: "architect", severity: away <= 21 ? "now" : "soon", area: "timings", title: `Exterior shoot ${dayOf(s.starts_at)} has no weather day`, detail: `"${s.title}" looks like an exterior day and nothing in the timing covers bad weather.`, action: "Add a weather day, and check the bid prices one (or a cover set)." });
    }
  }
  const delivery = upcoming.find((t) => t.kind === "delivery");
  if ((j.status === "awarded" || j.status === "in_production") && !delivery) {
    add({ key: "no-delivery", role: "architect", severity: "soon", area: "timings", title: "No delivery date in the timing", detail: "Without it, nothing can be planned back from the air date.", action: "Add the delivery or on-air date." });
  }
  if (delivery && shoots.length) {
    const lastShoot = shoots[shoots.length - 1];
    const post = days(lastShoot.starts_at, delivery.starts_at);
    if (post >= 0 && post < 10) {
      add({ key: "tight-post", role: "architect", severity: sev(days(j.today, lastShoot.starts_at)), area: "timings", title: `Only ${post} days from last shoot to delivery`, detail: "Edit, grade, sound, approvals and versioning all sit in that gap.", action: "Check the post schedule with the vendor and plan approval rounds." });
    }
  }
  const reviews = upcoming.filter((t) => t.kind === "review");
  if (j.status === "in_production" && shoots.length && !reviews.length) {
    add({ key: "no-approvals", role: "producer", severity: "soon", area: "timings", title: "No approval rounds planned", detail: "Shoot days are set but no client reviews are in the timing.", action: "Add the PPM, offline and online approval dates." });
  }

  if (j.buyoutsToCheck > 0) add({ key: "buyouts-check", role: "cost", severity: "soon", area: "buyouts", title: `${j.buyoutsToCheck} buyout line${j.buyoutsToCheck === 1 ? "" : "s"} from bids to check`, detail: "They aren't in the tracker until someone accepts them.", action: "Accept or reject each one." });
  for (const b of j.buyoutsEnding) {
    if (b.daysLeft > 90 || b.daysLeft < 0) continue;
    add({ key: `buyout-${b.name}-${b.ends_on}`, role: "cost", severity: b.daysLeft <= 30 ? "now" : b.daysLeft <= 60 ? "soon" : "later", area: "buyouts", title: `${b.name}: rights end in ${b.daysLeft} days`, detail: `Ends ${b.ends_on}. Using the film after that needs a renewal.`, action: "Ask the client whether the film runs on, and price the renewal." });
  }

  if (j.daysQuiet != null && j.daysQuiet >= 7 && j.status !== "delivered") {
    add({ key: "quiet", role: "producer", severity: j.daysQuiet >= 14 ? "now" : "soon", area: "team", title: `Quiet for ${j.daysQuiet} days`, detail: "Nothing has changed on this job in the tool.", action: "Check whether it's waiting on someone." });
  }
  return items;
}

// Health comes from the rules, never from the assistant.
export function healthOf(items: CheckItem[]): "on_track" | "attention" | "stuck" {
  const now = items.filter((i) => i.severity === "now" && i.source === "rule").length;
  // "Stuck" is a combination of things, never one signal on its own: agency
  // production changes all the time (Justin, 2026-12-22). The producer and
  // the assistant judge the rest together.
  if (now >= 3 || (now >= 2 && items.some((i) => i.key === "quiet" && i.severity === "now"))) return "stuck";
  if (now >= 1 || items.some((i) => i.severity === "soon" && i.source === "rule")) return "attention";
  return "on_track";
}

export const HEALTH_LABELS = { on_track: "Running well", attention: "Needs attention", stuck: "Stuck" } as const;

// What a person sees, given their noise level and what they've dismissed.
export function visibleItems(items: CheckItem[], level: "all" | "important" | "quiet", dismissed: Set<string>): CheckItem[] {
  const order: Record<Severity, number> = { now: 0, soon: 1, later: 2 };
  return items
    .filter((i) => !dismissed.has(fingerprint(i)))
    .filter((i) => level === "all" || i.severity === "now" || (level === "important" && i.severity === "soon"))
    .sort((a, b) => order[a.severity] - order[b.severity]);
}

// ---------------------------------------------------------------------------
// The assistant's part
// ---------------------------------------------------------------------------

export const jobCheckSchema = z.object({
  summary: z.string(),
  items: z.array(
    z.object({
      key: z.string(),
      role: z.enum(["producer", "cost", "architect"]),
      severity: z.enum(["now", "soon", "later"]),
      area: z.enum(["brief", "bids", "treatments", "timings", "buyouts", "team", "cost", "client"]),
      title: z.string(),
      detail: z.string(),
      action: z.string(),
    }),
  ),
});
export type JobCheck = z.infer<typeof jobCheckSchema>;

const clip = (s: string, n: number) => s.trim().replace(/\s+/g, " ").slice(0, n);

// Cleans the assistant's items and drops any that repeat a rule.
export function mergeChecks(rules: CheckItem[], ai: JobCheck | null): { summary: string | null; items: CheckItem[] } {
  if (!ai) return { summary: null, items: rules };
  const seen = new Set(rules.map((r) => r.title.toLowerCase()));
  const extra: CheckItem[] = [];
  for (const i of ai.items.slice(0, 12)) {
    const title = clip(i.title, 140);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    extra.push({
      key: `ai-${clip(i.key || title, 40).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      role: i.role,
      severity: i.severity,
      area: i.area,
      title,
      detail: clip(i.detail, 400),
      action: clip(i.action, 200),
      source: "ai",
    });
  }
  return { summary: clip(ai.summary, 1400) || null, items: [...rules, ...extra].slice(0, 40) };
}
