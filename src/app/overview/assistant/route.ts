import { aiEnabled, aiFake, askJob } from "@/lib/ai";
import { PORTFOLIO_ASK_SYSTEM, cleanTurns } from "@/lib/assistant";
import { textResponse } from "@/lib/ai-stream";
import { todayIso } from "@/lib/buyouts";
import { STATUS_LABELS, seesAllJobs } from "@/lib/domain";
import { logAiCall } from "@/lib/job-state";
import { loadPortfolio } from "@/lib/overview-data";
import { portfolioDossier, teamLoad } from "@/lib/portfolio";
import { hit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import type { ProfileRow } from "@/lib/database.types";

// The overview chat: questions about every job and the team, for the Head
// of Production and admins only.
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return new Response("Forbidden", { status: 403 });
  if (!aiEnabled()) return new Response("The assistant is switched off on this site.", { status: 503 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return new Response("Sign in again.", { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (!profile || !seesAllJobs(profile as ProfileRow)) return new Response("Not found", { status: 404 });
  if (!hit(`ask:${user.id}`, 30, 10 * 60_000)) return new Response("That's a lot of questions in a short time. Wait a few minutes.", { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const turns = cleanTurns((body as { messages?: unknown })?.messages);
  if (!turns) return new Response("Ask a question.", { status: 400 });

  const today = todayIso();
  const data = await loadPortfolio(supabase, user.id);
  const dossier = portfolioDossier(data.jobs, teamLoad(data.jobs, today, data.people), today, (s) => STATUS_LABELS[s]);

  if (aiFake()) {
    return new Response(`Test answer about ${data.jobs.length} jobs: ${turns[turns.length - 1].content.slice(0, 80)}`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return textResponse(askJob(dossier, turns, PORTFOLIO_ASK_SYSTEM, "portfolio"), (usage) => logAiCall(supabase, user.id, null, "ask-portfolio", usage));
}
