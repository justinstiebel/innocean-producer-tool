import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { BRIEF_KIND_LABELS, COST_CATEGORY_LABELS } from "@/lib/costs";
import { STATUS_LABELS, ROLE_LABELS, formatMoney, personName } from "@/lib/domain";
import { BUYOUT_KIND_LABELS, mediaText, todayIso } from "@/lib/buyouts";
import { formatWhen } from "@/lib/timings";
import { readSummary } from "@/lib/treatments";
import { ruleChecks, type RuleInput } from "@/lib/job-checks";
import { costsOf, rulesFor, type JobRows } from "@/lib/job-rules";
import type {
  AgencyCostRow,
  AuditRow,
  BidLineRow,
  BidRow,
  BriefRow,
  BuyoutProposalRow,
  BuyoutRow,
  JobMemberRow,
  JobRow,
  ProfileRow,
  TimingRow,
  TreatmentRow,
} from "@/lib/database.types";

type Client = Awaited<ReturnType<typeof createClient>>;

// Everything the assistant may know about one job, read with the signed-in
// person's own rights, as plain text (the "dossier") plus the facts the fixed
// rules need. Nothing from other jobs goes in.

export type JobContext = {
  job: JobRow;
  canSeeCosts: boolean;
  rules: RuleInput;
  dossier: string;
};

const cut = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n)} […]` : t;
};

export async function loadJobContext(supabase: Client, jobId: string, canSeeCosts: boolean): Promise<JobContext | null> {
  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (!jobData) return null;
  const job = jobData as JobRow;
  const nothing = Promise.resolve({ data: [] as unknown[] });

  const [members, briefs, bids, lines, costs, treatments, timings, buyouts, proposals, audit] = await Promise.all([
    supabase.from("job_members").select("*").eq("job_id", jobId),
    supabase.from("briefs").select("*").eq("job_id", jobId).order("version", { ascending: false }),
    canSeeCosts ? supabase.from("bids").select("*").eq("job_id", jobId).order("created_at") : nothing,
    canSeeCosts ? supabase.from("bid_lines").select("*").eq("job_id", jobId) : nothing,
    canSeeCosts ? supabase.from("agency_costs").select("*").eq("job_id", jobId) : nothing,
    supabase.from("treatments").select("*").eq("job_id", jobId),
    supabase.from("timings").select("*").eq("job_id", jobId).order("starts_at"),
    canSeeCosts ? supabase.from("buyouts").select("*").eq("job_id", jobId) : nothing,
    canSeeCosts ? supabase.from("buyout_proposals").select("*").eq("job_id", jobId).eq("status", "proposed") : nothing,
    supabase.from("audit_log").select("*").eq("job_id", jobId).order("created_at", { ascending: false }).limit(20),
  ]);

  const memberRows = (members.data ?? []) as JobMemberRow[];
  const { data: profData } = memberRows.length
    ? await supabase.from("profiles").select("*").in("id", memberRows.map((m) => m.user_id))
    : { data: [] };
  const people = new Map(((profData ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));

  const briefRows = (briefs.data ?? []) as BriefRow[];
  const allBids = (bids.data ?? []) as BidRow[];
  const lineRows = (lines.data ?? []) as BidLineRow[];
  const costRows = (costs.data ?? []) as AgencyCostRow[];
  const tRows = (treatments.data ?? []) as TreatmentRow[];
  const timingRows = (timings.data ?? []) as TimingRow[];
  const buyoutRows = (buyouts.data ?? []) as BuyoutRow[];
  const propRows = (proposals.data ?? []) as BuyoutProposalRow[];
  const auditRows = (audit.data ?? []) as AuditRow[];
  const money = (n: number | null) => formatMoney(n, job.currency);
  const today = todayIso();

  const rows: JobRows = {
    job,
    members: memberRows,
    briefs: briefRows,
    bids: allBids,
    lines: lineRows,
    costs: costRows,
    treatments: tRows,
    timings: timingRows,
    buyouts: buyoutRows,
    proposals: propRows,
    lastActivityAt: auditRows[0]?.created_at ?? job.updated_at,
  };
  const { cmp, agency, currentCost } = costsOf(rows);
  const latestBrief = (k: BriefRow["kind"]) => briefRows.find((b) => b.kind === k) ?? null;
  const rules = rulesFor(rows, today, canSeeCosts);

  // The dossier, in the order a producer would brief a colleague.
  const out: string[] = [];
  out.push(`# Job ${job.job_number ?? ""}: ${job.title}`);
  out.push(
    [
      `Today: ${today}`,
      `Stage: ${STATUS_LABELS[job.status]} (flow: Brief, Triple bid, Approve, Working, Wrap, Complete)`,
      `Client: ${[job.client, job.brand, job.campaign].filter(Boolean).join(" / ") || "not set"}`,
      canSeeCosts ? `Budget target: ${money(job.budget_target_net)} net` : null,
      `Bidding: ${job.bidding_mode}`,
      job.notes ? `Job notes: ${cut(job.notes, 1500)}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  out.push(`## Team\n${memberRows.map((m) => `- ${people.get(m.user_id) ?? "Someone"}: ${ROLE_LABELS[m.role]}`).join("\n") || "- nobody yet"}`);

  for (const kind of ["creative_brief", "production_brief", "client_brief"] as const) {
    const b = latestBrief(kind);
    out.push(
      b
        ? `## ${BRIEF_KIND_LABELS[kind]} (version ${b.version}, ${b.created_at.slice(0, 10)}${b.change_note ? `, change: ${b.change_note}` : ""})\n${cut(b.body, 8000) || "(uploaded file, no readable text yet)"}`
        : `## ${BRIEF_KIND_LABELS[kind]}\nNot in yet.`,
    );
  }

  if (canSeeCosts) {
    const bidText = allBids.map((b) => {
      const ls = lineRows.filter((l) => l.bid_id === b.id);
      const parent = b.follows_bid_id ? allBids.find((x) => x.id === b.follows_bid_id)?.vendor : null;
      return [
        `### ${b.kind === "follow_up" ? `Follow-up bid from ${b.vendor} (adds to ${parent ?? "main bid"})` : `Bid from ${b.vendor}`}: ${b.status}`,
        [b.director && `Director ${b.director}`, b.executive_producer && `EP ${b.executive_producer}`, b.received_on && `received ${b.received_on}`, b.file_id ? "bid document uploaded" : "no bid document", b.kind === "follow_up" ? null : b.nda_signed_on ? `NDA signed ${b.nda_signed_on}` : "NDA NOT signed"].filter(Boolean).join(", "),
        ls.length ? ls.map((l) => `- ${COST_CATEGORY_LABELS[l.category]}: ${money(Number(l.amount_net))}${l.note ? ` (${l.note})` : ""}`).join("\n") : "- no figures entered",
        b.notes ? `Notes: ${cut(b.notes, 1500)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    });
    out.push(`## Bids (net, ${job.currency})\n${bidText.join("\n\n") || "None yet."}`);
    // Learning from past jobs, cost only and like for like: the same
    // company's bids on other jobs this person can see, line by line.
    const vendors = [...new Set(allBids.filter((b) => b.kind !== "follow_up").map((b) => b.vendor))].slice(0, 10);
    if (vendors.length) {
      const { data: pastData } = await supabase.from("bids").select("id, job_id, vendor, status, received_on, created_at, currency, kind").neq("job_id", jobId).in("vendor", vendors).order("created_at", { ascending: false }).limit(40);
      const past = (pastData ?? []) as Pick<BidRow, "id" | "job_id" | "vendor" | "status" | "received_on" | "created_at" | "currency" | "kind">[];
      if (past.length) {
        const [{ data: pastLines }, { data: pastJobs }] = await Promise.all([
          supabase.from("bid_lines").select("bid_id, category, amount_net").in("bid_id", past.map((b) => b.id)),
          supabase.from("jobs").select("id, job_number, title, created_at").in("id", [...new Set(past.map((b) => b.job_id))]),
        ]);
        const jobsById = new Map(((pastJobs ?? []) as Pick<JobRow, "id" | "job_number" | "title" | "created_at">[]).map((j) => [j.id, j]));
        const linesOf = (id: string) => ((pastLines ?? []) as Pick<BidLineRow, "bid_id" | "category" | "amount_net">[]).filter((l) => l.bid_id === id);
        const text = past.map((b) => {
          const pj = jobsById.get(b.job_id);
          const year = (b.received_on ?? b.created_at).slice(0, 4);
          const ls = linesOf(b.id).map((l) => `${COST_CATEGORY_LABELS[l.category]} ${formatMoney(Number(l.amount_net), b.currency)}`).join("; ");
          return `- ${b.vendor}, ${year}, job ${pj?.job_number ?? "?"}${b.kind === "follow_up" ? " (follow-up)" : ""}, bid ${b.status}: ${ls || "no figures entered"}`;
        });
        out.push(
          `## The same companies on other jobs (cost history only)
Use only for like-for-like cost: same company, same cost line, over time. Never compare the creative or the treatments. Country and unit rates are not recorded, so say what was compared and that scope may differ; the creative may explain a difference.
${text.join("\n")}`,
        );
      }
    }
    const flagText = cmp.bids.flatMap((s) => s.flags.map((f) => `- ${s.vendor}: ${f.text}`));
    if (flagText.length) out.push(`## Calculated checks on the bids\n${flagText.join("\n")}`);
    out.push(
      `## Bottom line\nAgency own costs: ${money(agency)} (${costRows.map((c) => `${c.label} ${money(Number(c.amount_net))}`).join(", ") || "none"})\n` +
        (currentCost != null ? `Approved bid + follow-ups + agency costs: ${money(currentCost)}` : "No bid approved yet."),
    );
  }

  const tText = tRows.map((t) => {
    const s = readSummary(t.summary);
    return `### Treatment from ${t.vendor}\n${s ? `${s.logline}\n${cut(s.approach, 1200)}${s.questions?.length ? `\nOpen questions: ${s.questions.join("; ")}` : ""}` : "Not summarised yet."}`;
  });
  out.push(`## Treatments\n${tText.join("\n\n") || "None yet."}`);

  out.push(
    `## Timings (Berlin time)\n${
      timingRows
        .map((t) => `- ${t.starts_at.slice(0, 10)} ${formatWhen(t.starts_at, t.ends_at, t.all_day)}: [${t.kind}] ${t.title}${t.location ? ` @ ${t.location}` : ""}${t.source ? ` (from ${t.source})` : ""}${t.notes ? ` – ${cut(t.notes, 200)}` : ""}`)
        .join("\n") || "Nothing planned yet."
    }`,
  );

  if (canSeeCosts) {
    out.push(
      `## Buyouts in the tracker\n${
        buyoutRows
          .map((b) => `- ${BUYOUT_KIND_LABELS[b.kind]}: ${b.name}, ${mediaText(b.media)}, ${b.territories ?? "territories not set"}, ${b.starts_on} to ${b.ends_on ?? "no end"}${b.fee != null ? `, ${money(b.fee)}` : ""}${b.extension_terms ? `, renewal: ${b.extension_terms}` : ""}`)
          .join("\n") || "None."
      }${propRows.length ? `\nWaiting for the producer to check: ${propRows.map((p) => p.name).join(", ")}` : ""}`,
    );
  }

  out.push(`## Recent activity\n${auditRows.slice(0, 12).map((a) => `- ${a.created_at.slice(0, 16).replace("T", " ")}: ${a.action} ${a.entity}`).join("\n") || "None."}`);

  return { job, canSeeCosts, rules, dossier: out.join("\n\n") };
}

export function checksFor(ctx: JobContext) {
  return ruleChecks(ctx.rules);
}
