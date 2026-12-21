"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refreshJobCheck } from "@/app/jobs/assistant-actions";

// Reads the job in the background when the last read is old, once per visit.
export function AutoRead({ jobId }: { jobId: string }) {
  const started = useRef(false);
  const router = useRouter();
  const [, start] = useTransition();
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fd = new FormData();
    fd.set("job_id", jobId);
    start(async () => {
      const result = await refreshJobCheck({}, fd);
      if (result.ok) router.refresh();
    });
  }, [jobId, router]);
  return null;
}
