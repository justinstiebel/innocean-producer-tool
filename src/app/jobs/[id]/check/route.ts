import { aiEnabled } from "@/lib/ai";
import { refreshJobState } from "@/lib/job-state";
import { hit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

// The assistant's background read of a job. A plain request, not a server
// action: React holds every page change until a running action has finished,
// and a read of a big job takes most of a minute.

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  // Same-site requests only.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return new Response("Forbidden", { status: 403 });
  if (!aiEnabled()) return new Response("The assistant is switched off on this site.", { status: 503 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response("Sign in again.", { status: 401 });
  if (!hit(`ai:${auth.user.id}`, 20, 10 * 60_000)) return new Response("Wait a few minutes.", { status: 429 });
  const { data: canEdit } = await supabase.rpc("can_edit_job", { p_job_id: id });
  if (!canEdit) return new Response("Not found", { status: 404 });

  const result = await refreshJobState(supabase, auth.user.id, id);
  return "error" in result ? new Response(result.error, { status: 502 }) : new Response(null, { status: 204 });
}
