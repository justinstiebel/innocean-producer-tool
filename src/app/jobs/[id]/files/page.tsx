import { notFound } from "next/navigation";
import { FileText, Upload } from "lucide-react";
import { FileUpload } from "@/components/FileUpload";
import { Section } from "@/components/Section";
import { requireUser } from "@/lib/session";
import { FILE_KIND_LABELS, FILE_STAGES, canEditJob, formatBytes, formatDateTime, personName, uploadableKinds, seesAllJobs } from "@/lib/domain";
import type { JobFileRow, JobRow, ProfileRow } from "@/lib/database.types";
import { deleteFile } from "../../actions";

export const instant = false;

export default async function FilesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: fData }, { data: me }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_files").select("*").eq("job_id", id).order("created_at", { ascending: false }),
    supabase.from("job_members").select("role").eq("job_id", id).eq("user_id", profile.id).maybeSingle(),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const files = (fData ?? []) as JobFileRow[];
  const viewer = { role: me?.role ?? null, isAdmin: seesAllJobs(profile) };
  const editable = canEditJob(viewer);
  const kinds = uploadableKinds(viewer);

  const uploaders = [...new Set(files.map((f) => f.uploaded_by).filter(Boolean))] as string[];
  const { data: pData } = uploaders.length ? await supabase.from("profiles").select("*").in("id", uploaders) : { data: [] };
  const names = new Map(((pData ?? []) as ProfileRow[]).map((p) => [p.id, personName(p)]));

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Files</h1>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">{files.length} {files.length === 1 ? "file" : "files"}</span>
        </div>
      </div>

      {error === "file" && <p className="notice error" role="alert">That file couldn’t be deleted.</p>}

      {kinds.length > 0 && (
        <Section id="upload" icon={Upload} title="Upload" description="PDF, Word, Excel, PowerPoint, images, video, audio or ZIP.">
          <div className="section-body padded">
            <FileUpload jobId={job.id} kinds={kinds} />
          </div>
        </Section>
      )}

      {FILE_STAGES.map((stage) => {
        const inStage = files.filter((f) => stage.kinds.includes(f.kind));
        return (
          <Section key={stage.key} id={stage.key} icon={FileText} title={stage.title} description={stage.hint}
            aside={<span className="faint small">{inStage.length}</span>}>
            <div className="section-body">
              {inStage.length === 0 ? (
                <p className="file-empty">Nothing here yet.</p>
              ) : (
                <ul className="file-list">
                  {inStage.map((f) => (
                    <li key={f.id} className="file-row">
                      <span className="file-name">
                        <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
                        <a href={`/jobs/${job.id}/files/${f.id}`}>{f.name}</a>
                        <span className="tag">{FILE_KIND_LABELS[f.kind]}</span>
                      </span>
                      <span className="file-meta">
                        {formatDateTime(f.created_at)}
                        {f.uploaded_by && <> · {names.get(f.uploaded_by) ?? "Someone"}</>}
                        {f.size_bytes != null && <> · {formatBytes(f.size_bytes)}</>}
                      </span>
                      {editable ? (
                        <form action={deleteFile}>
                          <input type="hidden" name="file_id" value={f.id} />
                          <input type="hidden" name="job_id" value={job.id} />
                          <button type="submit" className="quiet danger" aria-label={`Delete ${f.name}`}>Delete</button>
                        </form>
                      ) : <span />}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Section>
        );
      })}
    </div>
  );
}
