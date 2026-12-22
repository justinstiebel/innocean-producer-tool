"use client";

import { usePathname } from "next/navigation";
import { Studio } from "./Studio";
import type { JobStatus } from "@/lib/database.types";

export type ChatSetup = { on: boolean; head: boolean; jobs: { id: string; status: JobStatus; currency: string }[] };

const JOB_SECTION: Record<string, { greeting: string; starters: string[]; placeholder: string }> = {
  "": { greeting: "What's happening on this job?", starters: ["What's missing?", "What's next?", "Plan the shoot"], placeholder: "Tell the job what's happening…" },
  briefs: { greeting: "Anything new on the briefs?", starters: ["What's missing from the brief?", "Questions for the client"], placeholder: "Tell it what changed in the brief…" },
  treatments: { greeting: "Questions on the treatments?", starters: ["What does each treatment need?", "Draft notes to the directors"], placeholder: "Ask about the treatments…" },
  bids: { greeting: "Anything on the bids?", starters: ["Where are the bids apart?", "Benchmark against past jobs"], placeholder: "Tell it about a bid…" },
  timings: { greeting: "Anything moving on the timings?", starters: ["Is the plan safe if it rains?", "What date is missing?"], placeholder: "e.g. PPM moved to Thursday 10:00" },
  buyouts: { greeting: "Anything on usage and buyouts?", starters: ["What runs out soon?", "Draft a renewal note"], placeholder: "Ask about usage and buyouts…" },
  team: { greeting: "Anything on the team?", starters: ["Who has room for this?"], placeholder: "Ask about the team on this job…" },
  client: { greeting: "Getting ready for the client?", starters: ["What will the client ask?"], placeholder: "Ask how to present it…" },
  files: { greeting: "Looking for something?", starters: ["Which is the latest brief?"], placeholder: "Ask about the files…" },
};

// The chat bar: always at the bottom, on every page, like a play bar. It
// knows where you are: a job, the team, or all jobs. One conversation per
// place; it stays while you move between that place's pages.
export function ChatBar({ setup }: { setup: ChatSetup }) {
  const path = usePathname();
  if (!setup.on) return null;
  const parts = path.split("/").filter(Boolean);

  if (parts[0] === "jobs" && parts[1] && /^[0-9a-f-]{36}$/i.test(parts[1])) {
    const job = setup.jobs.find((j) => j.id === parts[1]);
    if (!job) return null;
    const s = JOB_SECTION[parts[2] ?? ""] ?? JOB_SECTION[""];
    return (
      <Studio
        key={`job-${job.id}`}
        bar
        jobId={job.id}
        status={job.status}
        currency={job.currency}
        label="Talk to this job"
        greeting={s.greeting}
        placeholder={s.placeholder}
        starters={s.starters}
      />
    );
  }
  if (!setup.head) return null;
  if (parts[0] === "overview" && parts[1] === "team") {
    return (
      <Studio
        key="team"
        bar
        endpoint="/overview/team/studio"
        label="Talk about the team"
        greeting="Who's joining the team?"
        placeholder="e.g. Anna Berg joins as senior producer, anna.berg@innocean.eu"
        starters={["Add someone to the team", "Add a freelance producer", "Who has room next month?"]}
      />
    );
  }
  if (parts[0] === "overview" || parts[0] === "jobs" || parts[0] === "buyouts") {
    return (
      <Studio
        key="all"
        bar
        endpoint="/overview/studio"
        label="Ask about all jobs"
        greeting="What would you like to know across the jobs?"
        placeholder="Ask about any job or anyone…"
        starters={["What needs me this week?", "Who has room next month?", "Any shoot clashes?"]}
      />
    );
  }
  return null;
}
