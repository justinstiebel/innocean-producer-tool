import { Suspense } from "react";
import type { createClient } from "@/lib/supabase/server";
import { aiEnabled } from "@/lib/ai";
import { healthOf, ruleChecks, visibleItems } from "@/lib/job-checks";
import { loadJobContext } from "@/lib/job-context";
import { isStale, readItems } from "@/lib/job-state";
import type { JobStateRow, ProfileRow } from "@/lib/database.types";
import { AutoRead } from "./AutoRead";
import { JobAssistant } from "./JobAssistant";

type Client = Awaited<ReturnType<typeof createClient>>;

type Props = { supabase: Client; jobId: string; profile: ProfileRow; editable: boolean };

// Streams in after the rest of the job page, so the page itself stays fast.
export function JobAssistantSection(props: Props) {
  return (
    <Suspense fallback={<div className="assistant assistant-loading" aria-busy="true"><span className="sk sk-line" style={{ width: "40%" }} /><span className="sk sk-line" /><span className="sk sk-line" style={{ width: "70%" }} /></div>}>
      <Inner {...props} />
    </Suspense>
  );
}

async function Inner({ supabase, jobId, profile, editable }: Props) {
  const [{ data: stateData }, { data: dismissed }, ctx] = await Promise.all([
    supabase.from("job_state").select("*").eq("job_id", jobId).maybeSingle(),
    supabase.from("ai_dismissals").select("fingerprint").eq("job_id", jobId),
    loadJobContext(supabase, jobId, true),
  ]);
  if (!ctx) return null;
  const state = stateData as JobStateRow | null;
  // Fixed checks are always live; the assistant's own points come from its last read.
  const rules = ruleChecks(ctx.rules);
  const aiItems = readItems(state?.items).filter((i) => i.source === "ai");
  const all = [...rules, ...aiItems];
  const gone = new Set(((dismissed ?? []) as { fingerprint: string }[]).map((d) => d.fingerprint));
  const level = profile.ai_level ?? "important";
  const shown = visibleItems(all, level, gone);
  const hidden = visibleItems(all, "all", gone).length - shown.length;
  const aiOn = aiEnabled();
  const stale = isStale(state?.generated_at);
  return (
    <>
      <JobAssistant
        jobId={jobId}
        health={healthOf(rules)}
        summary={aiOn ? state?.summary ?? null : null}
        items={shown}
        hiddenCount={hidden}
        generatedAt={state?.generated_at ?? null}
        editable={editable}
        aiOn={aiOn}
        level={level}
      />
      {editable && aiOn && stale && <AutoRead jobId={jobId} />}
    </>
  );
}
