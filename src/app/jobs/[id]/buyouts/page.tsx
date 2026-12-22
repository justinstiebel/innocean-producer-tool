import { notFound } from "next/navigation";
import Link from "next/link";
import { BadgeCheck, CircleHelp, PencilLine, ReceiptText, Shuffle, Trash2 } from "lucide-react";
import { BuyoutProposals } from "@/components/BuyoutProposals";
import { Accordion, Section } from "@/components/Section";
import { BuyoutForm } from "@/components/BuyoutForm";
import { BuyoutSummary } from "@/components/BuyoutList";
import { whatIfHref } from "@/lib/what-if/areas";
import { requireUser } from "@/lib/session";
import { canEditJob, formatMoney, seesAllJobs } from "@/lib/domain";
import { buyoutStatus, sortByUrgency, todayIso } from "@/lib/buyouts";
import type { BuyoutProposalRow, BuyoutRow, JobFileRow, JobRole, JobRow } from "@/lib/database.types";
import { deleteBuyout } from "../../buyout-actions";

export const instant = false;

export default async function JobBuyoutsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const [{ data: mData }, { data: seeCosts }] = await Promise.all([
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
    supabase.rpc("can_see_costs", { p_job_id: id }),
  ]);
  const myRole = (mData as { role: JobRole } | null)?.role ?? null;
  const editable = canEditJob({ role: myRole, isAdmin: seesAllJobs(profile) });


  if (!seeCosts) {
    return (
      <>
        <div className="stack-lg">
          <div className="page-head"><h1>Buyouts</h1></div>
          <p className="muted">Buyouts include fees, so only producers and account people on this job can see them.</p>
        </div>
      </>
    );
  }

  const [{ data: bData }, { data: fData }, { data: pData }, { data: bidData }] = await Promise.all([
    supabase.from("buyouts").select("*").eq("job_id", id),
    supabase.from("job_files").select("id, name, kind").eq("job_id", id).eq("kind", "contract").order("created_at", { ascending: false }),
    supabase.from("buyout_proposals").select("*").eq("job_id", id).eq("status", "proposed").order("created_at"),
    supabase.from("bids").select("id, vendor, kind").eq("job_id", id),
  ]);
  const proposals = (pData ?? []) as BuyoutProposalRow[];
  const bidNames = new Map(
    ((bidData ?? []) as { id: string; vendor: string; kind: string }[]).map((b) => [b.id, b.kind === "follow_up" ? `follow-up from ${b.vendor}` : b.vendor]),
  );
  const today = todayIso();
  const buyouts = sortByUrgency((bData ?? []) as BuyoutRow[], today);
  const contracts = ((fData ?? []) as Pick<JobFileRow, "id" | "name">[]).map((f) => ({ id: f.id, name: f.name }));
  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const total = buyouts.reduce((s, b) => s + (b.fee ?? 0), 0);
  const urgent = buyouts.filter((b) => ["due", "soon"].includes(buyoutStatus(b, today)));

  return (
    <>
      <div className="stack-lg">
        <div className="page-head">
          <div className="spread">
            <h1>Buyouts</h1>
            {buyouts.length + proposals.length > 0 && (
              <Link className="button" href={whatIfHref(job.id, "usage")}>
                <Shuffle size={16} strokeWidth={1.75} aria-hidden="true" />
                What if…
              </Link>
            )}
          </div>
          <div className="meta">
            <span>{job.job_number}</span>
            {buyouts.length > 0 && <span className="dot-sep">{buyouts.length} {buyouts.length === 1 ? "buyout" : "buyouts"}</span>}
            {total > 0 && <span className="dot-sep">{formatMoney(total, job.currency)} in fees</span>}
          </div>
        </div>

        {urgent.length > 0 && (
          <div className="next-step">
            <span className="label">Running out</span>
            <span style={{ flex: 1 }}>
              {urgent.map((b) => b.name).join(", ")}
              <span className="muted"> · decide whether to extend before the end date</span>
            </span>
          </div>
        )}

        {proposals.length > 0 && (
          <Section
            id="check"
            icon={CircleHelp}
            title="From bids, to check"
            description="Lines read from the bids that buy usage rights. Accept each one into the tracker, or mark it as not a buyout."
            aside={<span className="tag tone-warn">{proposals.length} to check</span>}
          >
            <div className="section-body">
              <BuyoutProposals
                jobId={job.id}
                currency={job.currency}
                proposals={proposals}
                bidNames={bidNames}
                replaced={new Map(buyouts.map((b) => [b.id, { id: b.id, name: b.name }]))}
                editable={editable}
                contracts={contracts}
              />
            </div>
          </Section>
        )}

        {buyouts.length === 0 ? (
          <div className="empty">
            <ReceiptText size={20} aria-hidden="true" />
            <p style={{ margin: 0 }}>
              No buyouts yet. They come from the bids: each bid is read for usage rights, and you accept the lines here.
            </p>
            <Link className="button" href={`/jobs/${job.id}/bids`}>Go to the bids</Link>
          </div>
        ) : (
          <Section id="list" icon={BadgeCheck} title="Rights on this job" description="Most urgent first.">
            <div className="section-body">
              <ul className="timing-list">
                {buyouts.map((b) => (
                  <li key={b.id} className={`timing${buyoutStatus(b, today) === "expired" ? " past" : ""}`}>
                    <BuyoutSummary b={b} today={today} contract={b.file_id ? contractById.get(b.file_id) : null} />
                    {editable && (
                      <Accordion icon={PencilLine} title="Change or remove">
                        <BuyoutForm
                          jobId={job.id}
                          currency={job.currency}
                          contracts={contracts}
                          defaults={{
                            id: b.id,
                            kind: b.kind,
                            name: b.name,
                            holder: b.holder ?? "",
                            media: b.media,
                            territories: b.territories ?? "",
                            starts_on: b.starts_on,
                            ends_on: b.ends_on ?? "",
                            fee: b.fee === null ? "" : String(b.fee),
                            extension_terms: b.extension_terms ?? "",
                            notes: b.notes ?? "",
                            file_id: b.file_id ?? "",
                          }}
                        />
                        <form action={deleteBuyout} className="row" style={{ marginTop: 12 }}>
                          <input type="hidden" name="job_id" value={job.id} />
                          <input type="hidden" name="id" value={b.id} />
                          <button type="submit" className="quiet danger">
                            <Trash2 size={14} aria-hidden="true" /> Remove this buyout
                          </button>
                        </form>
                      </Accordion>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        )}

      </div>
    </>
  );
}
