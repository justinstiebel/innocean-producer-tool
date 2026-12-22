import { JobFlow } from "@/components/JobFlow";
import { JobAssistantSection } from "@/components/JobAssistantSection";
import { Studio } from "@/components/Studio";
import { aiEnabled } from "@/lib/ai";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Clapperboard,
  ClipboardList,
  History,
  ReceiptText,
  SlidersHorizontal,
  Trash2,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { JobForm } from "@/components/JobForm";
import { Accordion } from "@/components/Section";
import { requireUser } from "@/lib/session";
import {
  BIDDING_LABELS,
  ROLE_LABELS,
  canDeleteJob,
  canEditJob,
  canSeeCosts,
  describeAudit,
  formatDateTime,
  formatMoney,
  initials,
  nextStep,
  personName,
  seesAllJobs,
} from "@/lib/domain";
import { bottomLine, compareBids, foldFollowUps, type BidInput } from "@/lib/costs";
import { formatWhen } from "@/lib/timings";
import { buyoutStatus, todayIso } from "@/lib/buyouts";
import type {
  AgencyCostRow,
  AuditRow,
  BidLineRow,
  BidRow,
  BriefKind,
  BuyoutRow,
  CostCategory,
  FileKind,
  JobStatus,
  JobMemberRow,
  JobRow,
  PersonRow,
  ProfileRow,
  TimingRow,
} from "@/lib/database.types";
import { deleteJob, updateJob } from "../actions";

// Signed-in, per-person page: allowed to wait for data before showing.
export const instant = false;

const ERRORS: Record<string, string> = {
  delete: "The job couldn’t be deleted.",
};

type Tone = "good" | "warn" | "bad" | "none";
type Card = { href: string; icon: LucideIcon; label: string; value: string; sub?: string; tone?: Tone };

// Taps to start a conversation in the studio, by stage.
const STARTERS: Record<JobStatus, string[]> = {
  briefing: ["Plan the timing back from air date", "What do bidders need from us?", "Draft the brief email to three companies"],
  bidding: ["Compare the bids so far", "Chase the missing bids", "Is the shoot safe if it rains?"],
  awarded: ["Write the recommendation for the client", "Add our agency fee", "Plan the PPM"],
  in_production: ["What could slip this week?", "Plan the approval rounds", "Any add-ons to price?"],
  delivered: ["What is left to wrap?", "Are all buyouts dated?", "Draft the final cost note"],
  closed: ["Which buyouts renew soon?", "What did this job teach us?"],
};

const BRIEF_SHORT: Record<BriefKind, string> = {
  client_brief: "Client",
  creative_brief: "Creative",
  production_brief: "Production",
};

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();
  const now = new Date().toISOString();

  // One round of queries. Cost tables come back empty for people who
  // may not see costs; the database decides that.
  const [
    { data: jobData },
    { data: membersData },
    { count: inviteCount },
    { data: auditData },
    { data: briefData },
    { data: bidData },
    { data: lineData },
    { data: costData },
    { data: nextData },
    { data: treatmentData },
    { data: buyoutData },
    { data: fileData },
  ] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_members").select("*").eq("job_id", id).order("created_at"),
    supabase.from("job_invites").select("person_id", { count: "exact", head: true }).eq("job_id", id),
    supabase.from("audit_log").select("*").eq("job_id", id).order("created_at", { ascending: false }).limit(30),
    supabase.from("briefs").select("kind, version").eq("job_id", id),
    supabase.from("bids").select("*").eq("job_id", id).order("created_at"),
    supabase.from("bid_lines").select("*").eq("job_id", id),
    supabase.from("agency_costs").select("*").eq("job_id", id),
    supabase.from("timings").select("*").eq("job_id", id).gte("starts_at", now).order("starts_at").limit(1),
    supabase.from("treatments").select("id, summary").eq("job_id", id),
    supabase.from("buyouts").select("starts_on, ends_on").eq("job_id", id),
    supabase.from("job_files").select("kind").eq("job_id", id),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const members = (membersData ?? []) as JobMemberRow[];
  const audit = (auditData ?? []) as AuditRow[];
  const briefs = (briefData ?? []) as { kind: BriefKind; version: number }[];
  const { bids, lines } = foldFollowUps((bidData ?? []) as BidRow[], (lineData ?? []) as BidLineRow[]);
  const agencyCosts = (costData ?? []) as AgencyCostRow[];
  const next = ((nextData ?? []) as TimingRow[])[0];
  const treatments = (treatmentData ?? []) as { id: string; summary: unknown }[];
  const fileKinds = ((fileData ?? []) as { kind: FileKind }[]).map((f) => f.kind);
  const buyouts = (buyoutData ?? []) as Pick<BuyoutRow, "starts_on" | "ends_on">[];

  // Names for the team strip and activity.
  const ids = new Set<string>(members.map((m) => m.user_id));
  audit.forEach((a) => {
    if (a.actor) ids.add(a.actor);
    const uid = (a.details as Record<string, unknown>)?.user_id;
    if (typeof uid === "string") ids.add(uid);
  });
  const [{ data: peopleData }, { data: savedData }] = ids.size
    ? await Promise.all([
        supabase.from("profiles").select("*").in("id", [...ids]),
        supabase.from("people").select("user_id, full_name, title").in("user_id", [...ids]),
      ])
    : [{ data: [] }, { data: [] }];
  const saved = new Map(((savedData ?? []) as Pick<PersonRow, "user_id" | "full_name" | "title">[]).map((s) => [s.user_id!, s]));
  const people = new Map(
    ((peopleData ?? []) as ProfileRow[]).map((p) => [p.id, p.full_name ? p : { ...p, full_name: saved.get(p.id)?.full_name ?? null }]),
  );
  const names = Object.fromEntries([...people].map(([k, p]) => [k, personName(p)]));

  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const viewer = { role: myRole, isAdmin: seesAllJobs(profile) };
  const editable = canEditJob(viewer);
  const costs = canSeeCosts(viewer);
  const step = nextStep({
    jobId: job.id,
    canEdit: editable,
    teamSize: members.length + (inviteCount ?? 0),
    kinds: fileKinds,
    briefs: briefs.map((b) => b.kind),
    bids: bids.length,
  });
  const meta = [job.job_number, job.client, job.campaign].filter(Boolean) as string[];
  const money = (n: number | null) => formatMoney(n, job.currency);
  const base = `/jobs/${job.id}`;

  // ---- Glance: four visual tiles ------------------------------------------
  const glance = {
    cost: null as null | { total: number; budget: number | null; over: boolean },
    bids: { wanted: job.bidding_mode === "triple" ? 3 : 1, received: 0, awarded: null as string | null },
    next: next ? { title: next.title, days: Math.max(0, Math.round((Date.parse(next.starts_at) - Date.parse(now)) / 86_400_000)), when: formatWhen(next.starts_at, next.ends_at, next.all_day) } : null,
    briefs: { creative: false, production: false },
  };

  // ---- Highlights: one card per area, only what needs attention ----------
  const cards: Card[] = [];

  if (costs) {
    const inputs: BidInput[] = bids.map((b) => ({
      id: b.id,
      vendor: b.vendor,
      status: b.status,
      lines: Object.fromEntries(lines.filter((l) => l.bid_id === b.id).map((l) => [l.category, Number(l.amount_net)])) as Partial<
        Record<CostCategory, number>
      >,
    }));
    const summaries = compareBids(inputs, { budgetTarget: job.budget_target_net }).bids.filter((s) => s.total > 0);
    const line = bottomLine(summaries, agencyCosts.map((c) => Number(c.amount_net)), job.budget_target_net);
    glance.cost = { total: line?.total ?? 0, budget: job.budget_target_net, over: line?.difference != null && line.difference < 0 };
    if (line) {
      const over = line.difference != null && line.difference < 0;
      cards.push({
        href: `${base}/bids#bottom-line`,
        icon: Wallet,
        label: "Bottom line",
        value: money(line.total),
        sub:
          line.difference == null
            ? line.productionLabel
            : `${money(Math.abs(line.difference))} ${over ? "over" : "under"} the ${money(line.budgetTarget)} budget`,
        tone: line.difference == null ? "none" : over ? "bad" : "good",
      });
    } else {
      cards.push({ href: `${base}#details`, icon: Wallet, label: "Budget", value: money(job.budget_target_net), sub: "No bids yet", tone: "none" });
    }

    const awarded = bids.find((b) => b.status === "awarded");
    const received = bids.filter((b) => b.status !== "invited" && b.status !== "declined").length;
    const waiting = bids.filter((b) => b.status === "invited").length;
    glance.bids.received = received;
    glance.bids.awarded = awarded?.vendor ?? null;
    cards.push({
      href: `${base}/bids`,
      icon: ReceiptText,
      label: "Bids",
      value: awarded ? awarded.vendor : bids.length ? `${received} received` : "None yet",
      sub: awarded ? "Awarded" : waiting ? `Waiting for ${waiting}` : BIDDING_LABELS[job.bidding_mode],
      tone: awarded ? "good" : "none",
    });
  }

  cards.push({
    href: `${base}/timings`,
    icon: CalendarDays,
    label: "Next date",
    value: next ? next.title : "Nothing planned",
    sub: next ? formatWhen(next.starts_at, next.ends_at, next.all_day) : editable ? "Add the first date" : undefined,
    tone: "none",
  });

  const latest = new Map<BriefKind, number>();
  briefs.forEach((b) => latest.set(b.kind, Math.max(latest.get(b.kind) ?? 0, b.version)));
  const missing = (["creative_brief", "production_brief"] as BriefKind[]).filter((k) => !latest.has(k));
  glance.briefs = { creative: latest.has("creative_brief"), production: latest.has("production_brief") };
  cards.push({
    href: `${base}/briefs`,
    icon: ClipboardList,
    label: "Briefs",
    value: latest.size ? [...latest].map(([k, v]) => `${BRIEF_SHORT[k]} v${v}`).join(" · ") : "None yet",
    sub: missing.length ? `Missing: ${missing.map((k) => BRIEF_SHORT[k].toLowerCase()).join(" and ")} brief` : "All in",
    tone: missing.length ? "warn" : "good",
  });

  if (treatments.length) {
    const summarised = treatments.filter((t) => t.summary).length;
    cards.push({
      href: `${base}/treatments`,
      icon: Clapperboard,
      label: "Treatments",
      value: `${treatments.length} in`,
      sub: summarised === treatments.length ? "All summarised" : `${treatments.length - summarised} to summarise`,
      tone: "none",
    });
  }

  if (costs && buyouts.length) {
    const today = todayIso();
    const urgent = buyouts.filter((b) => ["due", "soon"].includes(buyoutStatus(b, today))).length;
    cards.push({
      href: `${base}/buyouts`,
      icon: BadgeCheck,
      label: "Buyouts",
      value: urgent ? `${urgent} running out` : `${buyouts.length} running`,
      sub: urgent ? "Within 90 days" : "Nothing ends soon",
      tone: urgent ? "warn" : "good",
    });
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="spread">
          <h1>{job.title}</h1>
        </div>
        <div className="meta">
          {meta.length ? meta.map((m, i) => <span key={i} className={i ? "dot-sep" : undefined}>{m}</span>) : <span>No job number yet</span>}
          <span className="dot-sep">You: {myRole ? ROLE_LABELS[myRole] : profile.is_admin ? "Admin" : profile.is_head ? "Head of Production" : "–"}</span>
        </div>
      </div>

      <JobFlow jobId={job.id} status={job.status} editable={editable} />

      {error && ERRORS[error] && <p className="notice error" role="alert">{ERRORS[error]}</p>}


      {editable && aiEnabled() ? (
        <>
        <Studio
          jobId={job.id}
          status={job.status}
          currency={job.currency}
          starters={STARTERS[job.status]}
          ndaMissing={bids.filter((b) => b.status !== "declined" && !b.nda_signed_on).map((b) => b.vendor)}
          next={
            step ? (
              <div className="next-step studio-next">
                <span className="label">Next</span>
                <Link href={step.href}>
                  {step.action}
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            ) : null
          }
        >
          <JobAssistantSection supabase={supabase} jobId={job.id} profile={profile} editable={editable} />
        </Studio>
        </>
      ) : (
        <>
          {editable && <JobAssistantSection supabase={supabase} jobId={job.id} profile={profile} editable={editable} />}
          {step && (
            <div className="next-step">
              <span className="label">Next</span>
              <span className="muted" style={{ flex: 1 }}>{step.text}</span>
              <Link href={step.href}>
                {step.action}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          )}
          <div className="highlights">
            {cards.map((c) => {
              const Icon = c.icon;
              return (
                <Link key={c.label} href={c.href} className={`highlight tone-${c.tone ?? "none"}`}>
                  <span className="highlight-label"><Icon size={14} strokeWidth={1.75} aria-hidden="true" /> {c.label}</span>
                  <span className="highlight-value">{c.value}</span>
                  {c.sub && <span className="highlight-sub">{c.sub}</span>}
                </Link>
              );
            })}
          </div>
        </>
      )}

      <nav className="glance" aria-label="At a glance">
        {glance.cost && (
          <Link href={`${base}/bids#bottom-line`} className={`gl${glance.cost.over ? " tone-bad" : ""}`}>
            <span className="notation">Cost</span>
            <strong className="gl-figure">{glance.cost.total ? money(glance.cost.total) : "–"}</strong>
            <span className="gl-meter" aria-hidden="true">
              <i style={{ width: `${glance.cost.budget ? Math.min(100, (glance.cost.total / glance.cost.budget) * 100) : 0}%` }} />
            </span>
            <span className="gl-sub">{glance.cost.budget ? `of ${money(glance.cost.budget)}` : "No budget set"}</span>
          </Link>
        )}
        {costs && (
          <Link href={`${base}/bids`} className="gl">
            <span className="notation">Bids</span>
            <span className="gl-dots" aria-label={`${glance.bids.received} of ${glance.bids.wanted} bids in`}>
              {Array.from({ length: Math.max(glance.bids.wanted, glance.bids.received) }, (_, i) => (
                <i key={i} className={i < glance.bids.received ? "on" : undefined} />
              ))}
            </span>
            <span className="gl-sub">{glance.bids.awarded ? `${glance.bids.awarded} approved` : `${glance.bids.received} of ${glance.bids.wanted} in`}</span>
          </Link>
        )}
        <Link href={`${base}/timings`} className="gl">
          <span className="notation">Next</span>
          {glance.next ? (
            <>
              <strong className="gl-figure">{glance.next.days === 0 ? "Today" : <>{glance.next.days}<small>{glance.next.days === 1 ? " day" : " days"}</small></>}</strong>
              <span className="gl-sub" title={glance.next.when}>{glance.next.title}</span>
            </>
          ) : (
            <>
              <strong className="gl-figure">–</strong>
              <span className="gl-sub">No dates yet</span>
            </>
          )}
        </Link>
        <Link href={`${base}/briefs`} className="gl">
          <span className="notation">Briefs</span>
          <span className="gl-briefs" aria-label={`Creative brief ${glance.briefs.creative ? "in" : "missing"}, production brief ${glance.briefs.production ? "in" : "missing"}`}>
            <i className={glance.briefs.creative ? "on" : undefined}>C</i>
            <i className={glance.briefs.production ? "on" : undefined}>P</i>
          </span>
          <span className="gl-sub">{missing.length ? `${missing.length} missing` : "All in"}</span>
        </Link>
      </nav>

      <section className="team-row" aria-labelledby="team-h">
        <h2 id="team-h" className="notation">Team</h2>
        <ul className="avatars">
          {members.slice(0, 8).map((m) => {
            const p = people.get(m.user_id);
            return (
              <li key={m.user_id} title={`${personName(p)}, ${ROLE_LABELS[m.role]}`}>
                <span className="avatar" aria-hidden="true">{initials(p)}</span>
                <span className="sr-only">{personName(p)}, {ROLE_LABELS[m.role]}</span>
              </li>
            );
          })}
          {(inviteCount ?? 0) > 0 && <li className="avatar-more" title="Invited, not signed in yet">+{inviteCount}</li>}
        </ul>
        <Link href={`${base}/team`} className="small">{editable ? "Manage" : "See all"}</Link>
      </section>

      {/* Folded: settings, full history, rare actions */}
      <div className="accordion-stack">
        <Accordion id="details" icon={SlidersHorizontal} title="Job details" summary={editable ? "Title, client, budget, status, notes" : "Read only"}>
          <JobForm action={updateJob} job={job} submitLabel="Save changes" winLabel="Lock it in" mode="edit" readOnly={!editable} />
        </Accordion>

        <Accordion id="activity" icon={History} title="All activity" summary={audit[0] ? `Last: ${formatDateTime(audit[0].created_at)}` : "Nothing yet"}>
          {audit.length === 0 ? (
            <p className="muted">Nothing yet.</p>
          ) : (
            <ul className="activity">
              {audit.map((a) => (
                <li key={a.id}>
                  <time dateTime={a.created_at}>{formatDateTime(a.created_at)}</time>
                  <span>
                    <strong style={{ fontWeight: 500 }}>{a.actor ? names[a.actor] ?? "Someone" : "System"}</strong>{" "}
                    {describeAudit(a, names)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Accordion>

        {canDeleteJob(viewer) && (
          <Accordion id="delete" icon={Trash2} title="Delete this job" summary="Only Head of Production">
            <form action={deleteJob} className="spread">
              <input type="hidden" name="id" value={job.id} />
              <p className="muted small" style={{ maxWidth: 440 }}>
                Deletes the job, its team and its files. The activity log keeps a record.
              </p>
              <button type="submit" className="danger">
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                Delete job
              </button>
            </form>
          </Accordion>
        )}
      </div>
    </div>
  );
}
