import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ReceiptText, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BidEditForm } from "@/components/BidForms";
import { Accordion, Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { canEditJob, canSeeCosts } from "@/lib/domain";
import { BID_STATUS_LABELS } from "@/lib/costs";
import type { BidLineRow, BidRow, CostCategory, JobFileRow, JobRow } from "@/lib/database.types";
import { deleteBid } from "../../../work-actions";

export const instant = false;

const UUID = /^[0-9a-f-]{36}$/i;

export default async function BidPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; bidId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id, bidId } = await params;
  const { error } = await searchParams;
  if (!UUID.test(id) || !UUID.test(bidId)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const { data: me } = await supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle();
  const viewer = { role: me?.role ?? null, isAdmin: profile.is_admin };
  if (!canSeeCosts(viewer)) notFound();

  const [{ data: bidData }, { data: lineData }, { data: fileData }] = await Promise.all([
    supabase.from("bids").select("*").eq("id", bidId).eq("job_id", id).maybeSingle(),
    supabase.from("bid_lines").select("*").eq("bid_id", bidId),
    supabase.from("job_files").select("*").eq("job_id", id).eq("kind", "bid").order("created_at", { ascending: false }),
  ]);
  if (!bidData) notFound();
  const bid = bidData as BidRow;
  const lines = Object.fromEntries(
    ((lineData ?? []) as BidLineRow[]).map((l) => [l.category, { amount: Number(l.amount_net), note: l.note }]),
  ) as Partial<Record<CostCategory, { amount: number; note: string | null }>>;
  const files = ((fileData ?? []) as JobFileRow[]).map((f) => ({ id: f.id, name: f.name }));
  const editable = canEditJob(viewer);

  return (
    <AppShell
      profile={profile}
      crumbs={[
        { label: "Jobs", href: "/jobs" },
        { label: job.title, href: `/jobs/${job.id}` },
        { label: "Bids", href: `/jobs/${job.id}/bids` },
        { label: bid.vendor },
      ]}
      jobId={job.id}
    >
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

        <Section
          id="bid"
          icon={ReceiptText}
          title="Bid"
          description={
            files.length
              ? "Enter the figures from the vendor’s bid. Link the bid file so anyone can check the source."
              : "Enter the figures from the vendor’s bid. Upload the bid file on the job page (type Bid) to link it here."
          }
        >
          <div className="section-body padded">
            <BidEditForm bid={bid} lines={lines} files={files} readOnly={!editable} />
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
    </AppShell>
  );
}
