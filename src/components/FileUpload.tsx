"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createUploadClient } from "@/lib/supabase/client";
import { prepareUpload, recordFile } from "@/app/jobs/actions";
import { PrimaryButton } from "./PrimaryButton";
import { FILE_KIND_LABELS, MAX_FILE_BYTES, formatBytes } from "@/lib/domain";
import type { FileKind } from "@/lib/database.types";

// Files go straight from the browser to private storage, then get
// recorded on the job. Both steps are checked by the database rules.
export function FileUpload({ jobId, kinds }: { jobId: string; kinds: FileKind[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<FileKind>(kinds[0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    const files = Array.from(input.current?.files ?? []);
    if (!files.length) return setMessage({ error: "Choose a file first." });
    const tooBig = files.find((f) => f.size > MAX_FILE_BYTES);
    if (tooBig) return setMessage({ error: `${tooBig.name} is over ${formatBytes(MAX_FILE_BYTES)}.` });

    setBusy(true);
    setMessage({});
    const storage = createUploadClient().storage.from("job-files");
    const done: string[] = [];
    for (const file of files) {
      // The server checks permission, type and size, then issues a
      // one-time upload link; it checks the content again afterwards.
      const ticket = await prepareUpload({ jobId, kind, name: file.name, size: file.size });
      if (ticket.error || !ticket.path || !ticket.token || !ticket.id) {
        setBusy(false);
        return setMessage({ error: ticket.error ?? `Couldn't upload ${file.name}.` });
      }
      const { error } = await storage.uploadToSignedUrl(ticket.path, ticket.token, file, {
        contentType: ticket.contentType,
      });
      if (error) {
        setBusy(false);
        return setMessage({ error: `Couldn't upload ${file.name}. Check the file type and size, then try again.` });
      }
      const result = await recordFile({ id: ticket.id, jobId, kind, name: file.name, path: ticket.path });
      if (result.error) {
        setBusy(false);
        return setMessage({ error: result.error });
      }
      done.push(file.name);
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    setMessage({ ok: `Uploaded ${done.join(", ")}.` });
    router.refresh();
  }

  return (
    <form onSubmit={upload} className="stack-sm">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 160px" }}>
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as FileKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>{FILE_KIND_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <label style={{ flex: "2 1 240px" }}>
          File
          <input ref={input} type="file" multiple />
        </label>
        <PrimaryButton label="Upload" win="Send it in" pendingLabel="Uploading…" pending={busy} />
      </div>
      {message.error && <p className="notice error" role="alert">{message.error}</p>}
      {message.ok && <p className="notice ok" role="status">{message.ok}</p>}
    </form>
  );
}
