import { Suspense } from "react";
import { connection } from "next/server";
import { AskJob } from "@/components/AskJob";
import { aiEnabled } from "@/lib/ai";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

// Job pages get "Ask this job" when the assistant is on, for the production
// side only (the job's producers, Head of Production, admins). It streams in
// on its own, so the page never waits for it.
export default function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <AskGate params={params} />
      </Suspense>
    </>
  );
}

async function AskGate({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!aiEnabled() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("can_edit_job", { p_job_id: id });
  return data ? <AskJob jobId={id} /> : null;
}
