import { AskJob } from "@/components/AskJob";
import { aiEnabled } from "@/lib/ai";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

// Job pages get "Ask this job" when the assistant is on, for the production
// side only (the job's producers, Head of Production, admins).
export default async function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  let ask = false;
  if (aiEnabled() && /^[0-9a-f-]{36}$/i.test(id)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("can_edit_job", { p_job_id: id });
    ask = Boolean(data);
  }
  return (
    <>
      {children}
      {ask && <AskJob jobId={id} jobTitle="This job" />}
    </>
  );
}
