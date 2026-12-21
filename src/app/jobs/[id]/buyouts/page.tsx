import { notFound } from "next/navigation";
import { BadgeCheck, PencilLine, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Accordion, Section } from "@/components/Section";
import { BuyoutForm } from "@/components/BuyoutForm";
import { BuyoutSummary } from "@/components/BuyoutList";
import { requireUser } from "@/lib/session";
import { canEditJob, formatMoney } from "@/lib/domain";
import { buyoutStatus, sortByUrgency, todayIso } from "@/lib/buyouts";
import type { BuyoutRow, JobFileRow, JobRole, JobRow } from "@/lib/database.types";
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
  const editable = canEditJob({ role: myRole, isAdmin: profile.is_admin });

  const crumbs = [{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Buyouts" }];

  if (!seeCosts) {
    return (
      <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
        <div className="stack-lg">
          <div className="page-head"><h1>Buyouts</h1></div>
          <p className="muted">Buyouts include fees, so only producers and account people on this job can see them.</p>
        </div>
      </AppShell>
    );
  }

  const [{ data: bData }, { data: fData }] = await Promise.all([
    supabase.from("buyouts").select("*").eq("job_id", id),
    supabase.from("job_files").select("id, name, kind").eq("job_id", id).eq("kind", "contract").order("created_at", { ascending: false }),
  ]);
  const today = todayIso();
  const buyouts = sortByUrgency((bData ?? []) as BuyoutRow[], today);
  const contracts = ((fData ?? []) as Pick<JobFileRow, "id" | "name">[]).map((f) => ({ id: f.id, name: f.name }));
  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const total = buyouts.reduce((s, b) => s + (b.fee ?? 0), 0);
  const urgent = buyouts.filter((b) => ["due", "soon"].includes(buyoutStatus(b, today)));

  return (
    <AppShell profile={profile} crumbs={crumbs} jobId={job.id}>
      <div className="stack-lg">
        <div className="page-head">
          <h1>Buyouts</h1>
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

        {buyouts.length === 0 ? (
          <p className="muted">{editable ? "No buyouts yet. Add the first one below." : "No buyouts yet."}</p>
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

        {editable && (
          <Section id="add" icon={Plus} title="Add a buyout" description="Actors, voices, music, stock footage and locations, with what the rights cover.">
            <div className="section-body padded">
              <BuyoutForm jobId={job.id} currency={job.currency} contracts={contracts} />
              {contracts.length === 0 && (
                <p className="faint small" style={{ marginTop: 12 }}>Upload contracts under Files as type Contract to link them here.</p>
              )}
            </div>
          </Section>
        )}
      </div>
    </AppShell>
  );
}
