"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, uuid } from "@/lib/action-helpers";
import { aiEnabled, briefPdfToText } from "@/lib/ai";
import { BRIEF_KINDS, BRIEF_KIND_LABELS } from "@/lib/costs";
import { fileExtension } from "@/lib/domain";
import type { BriefKind, JobFileRow } from "@/lib/database.types";

const AI_LIMIT = { limit: 10, windowMs: 10 * 60_000 };

const input = z.object({
  jobId: uuid,
  kind: z.enum(BRIEF_KINDS as [BriefKind, ...BriefKind[]]),
  fileId: uuid,
  changeNote: z.string().trim().max(500),
});

export type BriefFromFileResult = { error?: string; ok?: string; note?: string };

// A just-uploaded file becomes the next version of the brief. If it's a
// PDF and AI is on, its text is read out so the brief can be read here.
export async function addBriefFromFile(raw: { jobId: string; kind: BriefKind; fileId: string; changeNote: string }): Promise<BriefFromFileResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "That upload didn't look right. Try again." };
  const { jobId, kind, fileId, changeNote } = parsed.data;

  const { supabase, profile, limited } = await signedInWriter(AI_LIMIT, "ai");
  if (limited) return { error: TOO_FAST };

  // Through the person's own session: they must be able to see the file.
  const { data: fData } = await supabase.from("job_files").select("*").eq("id", fileId).eq("job_id", jobId).maybeSingle();
  const file = fData as JobFileRow | null;
  if (!file) return { error: "The uploaded file couldn't be found." };

  let body = "";
  let note: string | undefined;
  if (fileExtension(file.name) === "pdf" && aiEnabled()) {
    const { data: blob, error } = await supabase.storage.from("job-files").download(file.storage_path);
    if (error || !blob) {
      note = "The file couldn't be opened to read its text. You can type or paste it below.";
    } else {
      const result = await briefPdfToText(new Uint8Array(await blob.arrayBuffer()), BRIEF_KIND_LABELS[kind]);
      if ("text" in result) body = result.text;
      else note = `${result.error} You can type or paste the text below.`;
    }
  } else if (fileExtension(file.name) !== "pdf") {
    note = "Text is read automatically from PDFs only. Paste the text below if you want it readable here.";
  }

  const { data, error } = await supabase
    .from("briefs")
    .insert({ job_id: jobId, kind, body, file_id: file.id, change_note: changeNote || null, body_source: body ? "ai" : null })
    .select("version")
    .single();
  if (error) return { error: dbError(error.message, { action: "briefFromFile", user: profile.id }) };

  revalidatePath(`/jobs/${jobId}`, "layout");
  return { ok: `Saved as version ${data.version}.`, note };
}
