import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList, FileText, History, MessageSquareQuote, Palette, PencilLine, Sparkles } from "lucide-react";
import { BriefForm } from "@/components/BriefForm";
import { BriefUpload } from "@/components/BriefUpload";
import { Accordion, Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { canAddBrief, formatDateTime, personName, seesAllJobs } from "@/lib/domain";
import { BRIEF_KINDS, BRIEF_KIND_HINTS, BRIEF_KIND_LABELS } from "@/lib/costs";
import { briefBlocks } from "@/lib/briefs";
import { productionBriefTemplate } from "@/lib/brief-template";
import { aiEnabled } from "@/lib/ai";
import type { BriefKind, BriefRow, JobFileRow, JobRow, ProfileRow } from "@/lib/database.types";

export const instant = false;

const ICONS = { client_brief: MessageSquareQuote, creative_brief: Palette, production_brief: ClipboardList };

function BriefText({ body }: { body: string }) {
  const blocks = briefBlocks(body);
  const out: React.ReactNode[] = [];
  let items: string[] = [];
  const flushList = (key: number) => {
    if (items.length) out.push(<ul key={`l${key}`}>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>);
    items = [];
  };
  blocks.forEach((b, i) => {
    if (b.type === "item") return void items.push(b.text);
    flushList(i);
    out.push(b.type === "heading" ? <h3 key={i}>{b.text}</h3> : <p key={i}>{b.text}</p>);
  });
  flushList(blocks.length);
  return <div className="brief-doc">{out}</div>;
}

export default async function BriefsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: briefData }, { data: fileData }, { data: me }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("briefs").select("*").eq("job_id", id).order("version", { ascending: false }),
    supabase.from("job_files").select("*").eq("job_id", id),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const briefs = (briefData ?? []) as BriefRow[];
  const files = new Map(((fileData ?? []) as JobFileRow[]).map((f) => [f.id, f]));
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };
  const aiOn = aiEnabled();

  const authorIds = [...new Set(briefs.map((b) => b.created_by).filter(Boolean) as string[])];
  const { data: peopleData } = authorIds.length ? await supabase.from("profiles").select("*").in("id", authorIds) : { data: [] };
  const names = new Map(((peopleData ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));

  // The template starts with the job's own header and team filled in.
  const needsTemplate = !briefs.some((b) => b.kind === "production_brief") && canAddBrief(viewer, "production_brief");
  let template = "";
  if (needsTemplate) {
    const { data: members } = await supabase.from("job_members").select("user_id, role").eq("job_id", id);
    const ids = (members ?? []).map((m) => m.user_id as string);
    const { data: people } = ids.length ? await supabase.from("people").select("user_id, full_name").in("user_id", ids) : { data: [] };
    const nameOf = new Map((people ?? []).map((p) => [p.user_id as string, p.full_name as string]));
    const ROLE: Record<string, string> = { producer: "Producer", creative: "Creative", account: "Account" };
    const team = (members ?? [])
      .filter((m) => m.role !== "viewer" && nameOf.get(m.user_id as string))
      .map((m) => ({ name: nameOf.get(m.user_id as string)!, role: ROLE[m.role as string] ?? "Team" }));
    template = productionBriefTemplate(job, team);
  }

  const byline = (b: BriefRow) => (
    <>
      Version {b.version} · {formatDateTime(b.created_at)}
      {b.created_by && <> · {names.get(b.created_by) ?? "Someone"}</>}
      {b.change_note && <> · “{b.change_note}”</>}
    </>
  );
  const fileLink = (fileId: string | null) => {
    const f = fileId ? files.get(fileId) : undefined;
    return f ? (
      <Link href={`/jobs/${job.id}/files/${f.id}`} className="file-chip">
        <FileText size={14} aria-hidden="true" /> {f.name}
      </Link>
    ) : null;
  };

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Briefs</h1>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">Upload each brief; every new upload or correction is a new version.</span>
        </div>
      </div>

      {BRIEF_KINDS.map((kind: BriefKind) => {
        const versions = briefs.filter((b) => b.kind === kind);
        const latest = versions[0];
        const older = versions.slice(1);
        const may = canAddBrief(viewer, kind);
        const Icon = ICONS[kind];
        // The client brief is optional; keep it out of the way until used.
        if (kind === "client_brief" && !latest && !may) return null;
        return (
          <Section
            key={kind}
            id={kind}
            icon={Icon}
            title={BRIEF_KIND_LABELS[kind]}
            description={BRIEF_KIND_HINTS[kind]}
            aside={latest ? <span className="tag">Version {latest.version}</span> : <span className="faint small">Not in yet</span>}
          >
            <div className="section-body stack">
              {latest ? (
                <div className="stack-sm">
                  <div className="brief-meta">
                    {fileLink(latest.file_id)}
                    <span className="faint small">{byline(latest)}</span>
                  </div>
                  {latest.body ? (
                    <>
                      {latest.body_source === "ai" && (
                        <p className="ai-note"><Sparkles size={12} aria-hidden="true" /> Text read from the file by AI. The file is the original; correct the text if anything is off.</p>
                      )}
                      <BriefText body={latest.body} />
                    </>
                  ) : (
                    <p className="muted small">No readable text for this version yet. Open the file{may ? ", or add the text below" : ""}.</p>
                  )}
                </div>
              ) : (
                <p className="muted">{may ? "Not in yet. Upload the document below." : "Not in yet."}</p>
              )}

              {may && (
                <div className="inset stack-sm">
                  <BriefUpload jobId={job.id} kind={kind} isFirst={!latest} aiOn={aiOn} />
                  {kind === "production_brief" && !latest ? (
                    <Accordion icon={PencilLine} title="Start from the INNOCEAN template" summary="header filled in">
                      <BriefForm jobId={job.id} kind={kind} current={template} isFirst />
                    </Accordion>
                  ) : (
                    <Accordion icon={PencilLine} title={latest?.body ? "Correct the text" : "Type or paste the text instead"}>
                      <BriefForm jobId={job.id} kind={kind} current={latest?.body ?? ""} fileId={latest?.file_id} isFirst={!latest} />
                    </Accordion>
                  )}
                </div>
              )}

              {older.length > 0 && (
                <Accordion icon={History} title="Earlier versions" summary={`${older.length}`}>
                  <ol className="versions">
                    {older.map((b) => (
                      <li key={b.id} className="stack-sm">
                        <div className="brief-meta">
                          {fileLink(b.file_id)}
                          <span className="faint small">{byline(b)}</span>
                        </div>
                        {b.body && <details className="older-text"><summary className="small">Show text</summary><BriefText body={b.body} /></details>}
                      </li>
                    ))}
                  </ol>
                </Accordion>
              )}
            </div>
          </Section>
        );
      })}
    </div>
  );
}
