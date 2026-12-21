"use client";

import { createUploadClient } from "@/lib/supabase/client";
import { prepareUpload, recordFile } from "@/app/jobs/actions";
import type { FileKind } from "@/lib/database.types";

// Browser side of an upload: the server checks permission, type and size and
// issues a one-time link; the file goes straight to private storage; the
// server checks the content and records it on the job.
export async function uploadJobFile(jobId: string, kind: FileKind, file: File): Promise<{ id: string } | { error: string }> {
  const ticket = await prepareUpload({ jobId, kind, name: file.name, size: file.size });
  if (ticket.error || !ticket.path || !ticket.token || !ticket.id) return { error: ticket.error ?? `Couldn't upload ${file.name}.` };
  const storage = createUploadClient().storage.from("job-files");
  const { error } = await storage.uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: ticket.contentType });
  if (error) return { error: `Couldn't upload ${file.name}. Check the file type and size, then try again.` };
  const result = await recordFile({ id: ticket.id, jobId, kind, name: file.name, path: ticket.path });
  if (result.error) return { error: result.error };
  return { id: ticket.id };
}
