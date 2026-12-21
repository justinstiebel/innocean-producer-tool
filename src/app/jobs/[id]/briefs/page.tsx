import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, History, MessageSquareQuote, Palette, ClipboardList } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BriefForm } from "@/components/BriefForm";
import { Accordion, Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { canAddBrief, formatDateTime, personName } from "@/lib/domain";
import { BRIEF_KINDS, BRIEF_KIND_HINTS, BRIEF_KIND_LABELS } from "@/lib/costs";
import type { BriefKind, BriefRow, JobFileRow, JobRow, ProfileRow } from "@/lib/database.types";

export const instant = false;

const ICONS = { client_brief: MessageSquareQuote, creative_brief: Palette, production_brief: ClipboardList };

export default async function BriefsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const [{ data: briefData }, { data: fileData }, { data: me }] = await Promise.all([
    supabase.from("briefs").select("*").eq("job_id", id).order("version", { ascending: false }),
    supabase.from("job_files").select("*").eq("job_id", id).order("created_at", { ascending: false }),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
  ]);
  const briefs = (briefData ?? []) as BriefRow[];
  const files = (fileData ?? []) as JobFileRow[];
  const viewer = { role: me?.role ?? null, isAdmin: profile.is_admin };

  const authorIds = [...new Set(briefs.map((b) => b.created_by).filter(Boolean) as string[])];
  const { data: peopleData } = authorIds.length
    ? await supabase.from("profiles").select("*").in("id", authorIds)
    : { data: [] };
  const names = new Map(((peopleData ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));
  const fileName = new Map(files.map((f) => [f.id, f.name]));

  return (
    <AppShell
      profile={profile}
      crumbs={[{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Briefs" }]}
      jobId={job.id}
    >
      <div className="stack-lg">
        <div className="page-head">
          <h1>Briefs</h1>
          <div className="meta">
            <span>{job.job_number}</span>
            <span className="dot-sep">Every save is a new version. Nothing is overwritten.</span>
          </div>
        </div>

        {BRIEF_KINDS.map((kind: BriefKind) => {
          const versions = briefs.filter((b) => b.kind === kind);
          const latest = versions[0];
          const older = versions.slice(1);
          const may = canAddBrief(viewer, kind);
          const Icon = ICONS[kind];
          return (
            <Section
              key={kind}
              id={kind}
              icon={Icon}
              title={BRIEF_KIND_LABELS[kind]}
              description={BRIEF_KIND_HINTS[kind]}
              aside={latest ? <span className="tag">Version {latest.version}</span> : <span className="faint small">Not yet</span>}
            >
              <div className="section-body stack">
                {latest ? (
                  <div className="stack-sm">
                    <p className="brief-body">{latest.body}</p>
                    <p className="faint small">
                      {formatDateTime(latest.created_at)}
                      {latest.created_by && <> · {names.get(latest.created_by) ?? "Someone"}</>}
                      {latest.change_note && <> · {latest.change_note}</>}
                      {latest.file_id && fileName.get(latest.file_id) && (
                        <>
                          {" · "}
                          <Link href={`/jobs/${job.id}/files/${latest.file_id}`}>
                            <FileText size={12} aria-hidden="true" /> {fileName.get(latest.file_id)}
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="muted">{may ? "Nothing yet. Write it below or paste it in." : "Nothing yet."}</p>
                )}

                {older.length > 0 && (
                  <Accordion icon={History} title="Earlier versions" summary={`${older.length}`}>
                    <ol className="versions">
                      {older.map((b) => (
                        <li key={b.id} className="stack-sm">
                          <p className="small">
                            <strong>Version {b.version}</strong>
                            <span className="faint"> · {formatDateTime(b.created_at)}
                              {b.created_by && <> · {names.get(b.created_by) ?? "Someone"}</>}
                              {b.change_note && <> · {b.change_note}</>}
                            </span>
                          </p>
                          <p className="brief-body muted">{b.body}</p>
                        </li>
                      ))}
                    </ol>
                  </Accordion>
                )}

                {may && (
                  <div className="inset">
                    <BriefForm
                      jobId={job.id}
                      kind={kind}
                      current={latest?.body ?? ""}
                      isFirst={!latest}
                      files={files.map((f) => ({ id: f.id, name: f.name }))}
                    />
                  </div>
                )}
              </div>
            </Section>
          );
        })}
      </div>
    </AppShell>
  );
}
