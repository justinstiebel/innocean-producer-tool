import { aiEnabled, aiFake, studioStream } from "@/lib/ai";
import { PORTFOLIO_ASK_SYSTEM, cleanTurns } from "@/lib/assistant";
import { todayIso } from "@/lib/buyouts";
import { STATUS_LABELS, seesAllJobs } from "@/lib/domain";
import { logAiCall } from "@/lib/job-state";
import { loadPortfolio } from "@/lib/overview-data";
import { portfolioDossier, teamLoad } from "@/lib/portfolio";
import { hit } from "@/lib/rate-limit";
import { PORTFOLIO_TOOLS, VISUAL_RULES, parseCard } from "@/lib/studio";
import { fakeStudioResponse, studioResponse } from "@/lib/studio-stream";
import { createClient } from "@/lib/supabase/server";
import type { ProfileRow } from "@/lib/database.types";

// The overview studio: every job and the team, for heads of production and
// admins. Figures come back as tiles; links point at the job pages.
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
  const loads = teamLoad(data.jobs, today, data.people);
  const dossier = portfolioDossier(data.jobs, loads, today, (s) => STATUS_LABELS[s]) + `\n\n## Job links\n${data.jobs.map((j) => `- ${j.title}: /jobs/${j.id}`).join("\n")}`;

  if (aiFake()) {
    return fakeStudioResponse([
      { type: "text", text: `Test answer about ${data.jobs.length} jobs: ${turns[turns.length - 1].content.slice(0, 80)}` },
      { type: "card", card: parseCard("fake-facts", "show_facts", { facts: [{ label: "Active jobs", value: String(data.jobs.length) }, { label: "Producers", value: String(loads.length) }] })! },
      { type: "card", card: parseCard("fake-replies", "suggest_replies", { options: ["Who has room?", "Any shoot clashes?"] })! },
    ]);
  }
  const system = `${PORTFOLIO_ASK_SYSTEM}\n\n${VISUAL_RULES}\n- Link tiles to the job they are about (href from the job links).\nToday is ${today}.`;
  return studioResponse(studioStream(dossier, turns, system, PORTFOLIO_TOOLS, "portfolio"), (usage) => logAiCall(supabase, user.id, null, "ask-portfolio", usage), "overview_studio");
}
