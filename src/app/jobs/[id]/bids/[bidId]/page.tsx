import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, Columns3, Flag, ReceiptText, ShieldCheck, Trash2 } from "lucide-react";
import { NdaPanel } from "@/components/NdaPanel";
import { BidEditForm } from "@/components/BidForms";
import { BidSheet } from "@/components/BidSheet";
import { PdfPages } from "@/components/PdfPages";
import { ReadBudget } from "@/components/ReadBudget";
import { BuyoutProposals } from "@/components/BuyoutProposals";
import { FlagLineForm, ScanBidButton } from "@/components/BuyoutProposalForms";
import { aiEnabled } from "@/lib/ai";
import { buyoutStatus, todayIso, STATUS_LABELS as BUYOUT_STATUS_LABELS } from "@/lib/buyouts";
import { Accordion, Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { canEditJob, canSeeCosts, formatMoney, seesAllJobs } from "@/lib/domain";
import { BID_STATUS_LABELS } from "@/lib/costs";
import { sheetColumn, splitSections } from "@/lib/sheet";
import type { BidLineRow, BidRow, BuyoutProposalRow, BuyoutRow, CostCategory, JobFileRow, JobRow } from "@/lib/database.types";
import { deleteBid } from "../../../work-actions";

export const instant = false;

const UUID = /^[0-9a-f-]{36}$/i;

export default async function BidPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; bidId: string }>;
  searchParams: Promise<{ error?: string; view?: string }>;
}) {
  const { id, bidId } = await params;
  const { error, view: asked } = await searchParams;
  if (!UUID.test(id) || !UUID.test(bidId)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const { data: me } = await supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle();
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };
  if (!canSeeCosts(viewer)) notFound();

  const [{ data: bidData }, { data: lineData }, { data: fileData }, { data: mainData }, { data: propData }, { data: buyData }, { data: otherLines }] = await Promise.all([
    supabase.from("bids").select("*").eq("id", bidId).eq("job_id", id).maybeSingle(),
    supabase.from("bid_lines").select("*").eq("bid_id", bidId),
    supabase.from("job_files").select("*").eq("job_id", id).eq("kind", "bid").order("created_at", { ascending: false }),
    supabase.from("bids").select("id, vendor").eq("job_id", id).eq("kind", "main").neq("id", bidId).order("created_at"),
    supabase.from("buyout_proposals").select("*").eq("bid_id", bidId).order("created_at"),
    supabase.from("buyouts").select("*").eq("job_id", id),
    supabase.from("bid_lines").select("bid_id").eq("job_id", id).neq("bid_id", bidId).limit(1),
  ]);
  if (!bidData) notFound();
  const bid = bidData as BidRow;
  const lines = Object.fromEntries(
    splitSections((lineData ?? []) as BidLineRow[]).map((l) => [l.category, { amount: Number(l.amount_net), note: l.note, unit: l.unit, quantity: l.quantity == null ? null : Number(l.quantity), line_status: l.line_status, detail: l.detail }]),
  ) as Partial<Record<CostCategory, { amount: number; note: string | null; unit: BidLineRow["unit"]; quantity: number | null; line_status: BidLineRow["line_status"]; detail: BidLineRow["detail"] }>>;
  const files = ((fileData ?? []) as JobFileRow[]).map((f) => ({ id: f.id, name: f.name }));
  const editable = canEditJob(viewer);
  const sheet = sheetColumn(bid, (lineData ?? []) as BidLineRow[]);
  const file = ((fileData ?? []) as JobFileRow[]).find((f) => f.id === bid.file_id) ?? null;
  const pdf = file && /\.pdf$/i.test(file.name) ? file : null;
  const others = (otherLines ?? []).length > 0;
  // A bid opens on its figures; one without any opens where they are entered.
  const view = asked === "pdf" && file ? "pdf" : asked === "edit" || (asked !== "bid" && sheet.total <= 0) ? "edit" : "bid";
  // Lines taken over from the PDF must show in an edit form that is already open.
  const stamp = ((lineData ?? []) as BidLineRow[]).some((l) => l.detail?.some((d) => d.code)) ? "read" : "typed";
  const lineCount = Object.values(sheet.cells).reduce((a, c) => a + Object.values(c!.lines).flat().length, 0);
  const mainBids = ((mainData ?? []) as { id: string; vendor: string }[]).map((b) => ({ id: b.id, name: b.vendor }));
  const proposals = (propData ?? []) as BuyoutProposalRow[];
  const open = proposals.filter((p) => p.status === "proposed");
  const rejected = proposals.filter((p) => p.status === "rejected");
  const allBuyouts = (buyData ?? []) as BuyoutRow[];
  const fromThisBid = allBuyouts.filter((b) => b.bid_id === bid.id);
  const today = todayIso();

  return (
    <>
      <div className="stack-lg">
        <div className="page-head">
          <div className="spread">
            <h1>{bid.vendor}</h1>
            <span className="tag">{BID_STATUS_LABELS[bid.status]}</span>
          </div>
          <div className="meta">
            <span>{job.job_number}</span>
            <span className="dot-sep">
              <Link href={`/jobs/${job.id}/bids`}>
                <ArrowLeft size={12} aria-hidden="true" /> All bids
              </Link>
            </span>
          </div>
        </div>

        {error === "delete" && <p className="notice error" role="alert">The bid couldn’t be deleted.</p>}

        {!bid.nda_signed_on && (
          <Section id="nda" icon={ShieldCheck} title="NDA first" description="INNOCEAN's NDA, with this vendor's details. Signed before anything about the job is sent.">
            <div className="section-body padded">
              <NdaPanel bid={bid} project={job.campaign || job.title} readOnly={!editable} />
            </div>
          </Section>
        )}

        <nav className="bid-views" aria-label="This bid">
          {[
            { key: "bid", label: "Bid" },
            ...(file ? [{ key: "pdf", label: "Vendor’s file" }] : []),
            { key: "edit", label: editable ? "Edit" : "Details" },
          ].map((t) => (
            <Link key={t.key} href={`/jobs/${job.id}/bids/${bid.id}?view=${t.key}`} scroll={false} aria-current={view === t.key ? "page" : undefined}>{t.label}</Link>
          ))}
          {others && sheet.total > 0 && (
            <Link href={`/jobs/${job.id}/bids#compare`} className="bid-compare"><Columns3 size={14} aria-hidden="true" /> Side by side</Link>
          )}
        </nav>

        {view === "bid" && (
          <section id="sheet" className="stack" aria-label="The bid">
            <dl className="wi-tiles">
              <div className="wi-tile"><dt>Total, net</dt><dd><strong>{formatMoney(sheet.total, bid.currency)}</strong></dd></div>
              {sheet.facts.days && sheet.total > 0 && <div className="wi-tile"><dt>Per shoot day</dt><dd><strong>{formatMoney(Math.round(sheet.total / Number(bid.shoot_days)), bid.currency)}</strong><span>{sheet.facts.days} {sheet.facts.location}</span></dd></div>}
              <div className="wi-tile"><dt>Lines</dt><dd><strong>{lineCount || "–"}</strong>{!lineCount && <span>only totals so far</span>}</dd></div>
              {bid.offer_valid_until && <div className="wi-tile"><dt>Valid until</dt><dd><strong>{new Date(`${bid.offer_valid_until}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</strong></dd></div>}
            </dl>
            {editable && pdf && !lineCount && <ReadBudget jobId={job.id} bidId={bid.id} href={`/jobs/${job.id}/files/${pdf.id}`} currency={bid.currency} entered={sheet.total} />}
            <BidSheet cols={[{ ...sheet, comments: [bid.exclusions && `Not included: ${bid.exclusions}`, bid.payment_terms && `Payment: ${bid.payment_terms}`, bid.notes].filter(Boolean).join("\n\n") || null }]} currency={bid.currency} start="rows" analyse />
          </section>
        )}

        {view === "pdf" && file && (
          <section id="file" aria-label="Vendor’s file">
            {pdf ? (
              <PdfPages href={`/jobs/${job.id}/files/${pdf.id}`} name={pdf.name} />
            ) : (
              <p className="notice">{file.name} can’t be shown here. <a href={`/jobs/${job.id}/files/${file.id}`}>Download it</a> to open it.</p>
            )}
          </section>
        )}

        {view === "edit" && (
          <Section id="bid" icon={ReceiptText} title={editable ? "Edit the bid" : "Details"}>
            <div className="section-body padded stack">
              {editable && pdf && <ReadBudget jobId={job.id} bidId={bid.id} href={`/jobs/${job.id}/files/${pdf.id}`} currency={bid.currency} entered={sheet.total} />}
              <BidEditForm key={stamp} bid={bid} lines={lines} files={files} readOnly={!editable} mainBids={mainBids} />
            </div>
          </Section>
        )}

        {bid.nda_signed_on && (
          <Accordion icon={ShieldCheck} title="NDA" summary={`Signed ${bid.nda_signed_on}`}>
            <NdaPanel bid={bid} project={job.campaign || job.title} readOnly={!editable} />
          </Accordion>
        )}

        <Section
          id="buyouts"
          icon={BadgeCheck}
          title="Buyouts in this bid"
          description="Usage rights this bid buys: talent, music, footage, locations. Accepted lines go into the buyout tracker."
          aside={open.length > 0 ? <span className="tag tone-warn">{open.length} to check</span> : undefined}
        >
          <div className="section-body stack">
            {open.length > 0 && (
              <BuyoutProposals
                jobId={job.id}
                currency={bid.currency}
                proposals={open}
                bidNames={new Map([[bid.id, bid.vendor]])}
                replaced={new Map(allBuyouts.map((b) => [b.id, { id: b.id, name: b.name }]))}
                editable={editable}
              />
            )}
            {fromThisBid.length > 0 && (
              <ul className="plain-list">
                {fromThisBid.map((b) => (
                  <li key={b.id} className="spread">
                    <span><strong>{b.name}</strong> <span className="faint small">in the tracker</span></span>
                    <span className="small muted">{BUYOUT_STATUS_LABELS[buyoutStatus(b, today)]}</span>
                  </li>
                ))}
              </ul>
            )}
            {open.length === 0 && fromThisBid.length === 0 && (
              <p className="muted">
                {aiEnabled()
                  ? bid.file_id
                    ? "No buyout lines found yet. Read the bid, or flag a line yourself."
                    : "Upload the bid as a PDF and it's read for buyouts automatically."
                  : "Flag each buyout line in the bid below."}
              </p>
            )}
            {rejected.length > 0 && <p className="faint small">{rejected.length} {rejected.length === 1 ? "line" : "lines"} marked as not a buyout.</p>}
            {editable && (
              <div className="inset stack">
                {aiEnabled() && <ScanBidButton jobId={job.id} bidId={bid.id} hasProposals={proposals.length > 0} />}
                <Accordion icon={Flag} title="Flag a line yourself" summary="When a buyout was missed">
                  <FlagLineForm jobId={job.id} bidId={bid.id} />
                </Accordion>
              </div>
            )}
          </div>
        </Section>

        {editable && (
          <Accordion id="delete" icon={Trash2} title="Delete this bid" summary="Removes the bid and its cost lines">
            <form action={deleteBid} className="row">
              <input type="hidden" name="job_id" value={job.id} />
              <input type="hidden" name="bid_id" value={bid.id} />
              <p className="muted small" style={{ flex: 1, margin: 0 }}>
                The activity log keeps a record that it existed. Use Declined instead if you want to keep the figures.
              </p>
              <button type="submit" className="danger">
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                Delete bid
              </button>
            </form>
          </Accordion>
        )}
      </div>
    </>
  );
}
