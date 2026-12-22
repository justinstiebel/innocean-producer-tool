"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// One read per job at a time in this tab, however often the page is opened.
const reading = new Set<string>();

// Reads the job in the background when the last read is old. A plain request:
// clicks never wait for it, and it carries on when the person moves on.
export function AutoRead({ jobId }: { jobId: string }) {
  const router = useRouter();
  useEffect(() => {
    if (reading.has(jobId)) return;
    reading.add(jobId);
    fetch(`/jobs/${jobId}/check`, { method: "POST" })
      .then((res) => {
        // Show the new read only if the person is still on this page.
        if (res.ok && window.location.pathname === `/jobs/${jobId}`) router.refresh();
      })
      .catch(() => {})
      .finally(() => reading.delete(jobId));
  }, [jobId, router]);
  return null;
}
