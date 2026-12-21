"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addBriefFromFile } from "@/app/jobs/brief-actions";
import { uploadJobFile } from "@/lib/upload-client";
import { MAX_FILE_BYTES, formatBytes } from "@/lib/domain";
import type { BriefKind } from "@/lib/database.types";
import { PrimaryButton } from "./PrimaryButton";

// Upload the brief document; it becomes the next version.
export function BriefUpload({ jobId, kind, isFirst, aiOn }: { jobId: string; kind: BriefKind; isFirst: boolean; aiOn: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ error?: string; ok?: string; note?: string }>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) return setMessage({ error: "Choose the brief file first." });
    if (file.size > MAX_FILE_BYTES) return setMessage({ error: `${file.name} is over ${formatBytes(MAX_FILE_BYTES)}.` });
    setMessage({});
    setBusy("Uploading…");
    const uploaded = await uploadJobFile(jobId, kind, file);
    if ("error" in uploaded) {
      setBusy(null);
      return setMessage({ error: uploaded.error });
    }
    setBusy(aiOn && /\.pdf$/i.test(file.name) ? "Reading the brief…" : "Saving…");
    const result = await addBriefFromFile({ jobId, kind, fileId: uploaded.id, changeNote: note.current?.value ?? "" });
    setBusy(null);
    if (result.error) return setMessage({ error: result.error });
    if (input.current) input.current.value = "";
    if (note.current) note.current.value = "";
    setMessage({ ok: result.ok, note: result.note });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="stack-sm">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 240px" }}>
          {isFirst ? "Brief document" : "New version"}
          <input ref={input} type="file" accept=".pdf,.doc,.docx,.ppt,.pptx" />
        </label>
        {!isFirst && (
          <label style={{ flex: "2 1 220px" }}>
            What changed
            <input ref={note} maxLength={500} placeholder="e.g. Client added a 15s cut-down" />
          </label>
        )}
        <PrimaryButton label={isFirst ? "Upload brief" : "Upload new version"} win="Brief in" pendingLabel={busy ?? "Uploading…"} pending={Boolean(busy)} />
      </div>
      <p className="faint small">
        PDF, Word or PowerPoint. {aiOn ? "PDFs are read automatically so the text shows here; you can correct it." : "Earlier versions stay as they were."}
      </p>
      {message.error && <p className="notice error" role="alert">{message.error}</p>}
      {message.ok && <p className="notice ok" role="status">{message.ok}</p>}
      {message.note && <p className="notice" role="status">{message.note}</p>}
    </form>
  );
}
