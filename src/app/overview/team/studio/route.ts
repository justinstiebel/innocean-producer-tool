import { aiEnabled, aiFake, studioStream } from "@/lib/ai";
import { ASSISTANT_CHARACTER, cleanTurns } from "@/lib/assistant";
import { todayIso } from "@/lib/buyouts";
import { seesAllJobs } from "@/lib/domain";
import { logAiCall } from "@/lib/job-state";
import { hit } from "@/lib/rate-limit";
import { TEAM_TOOLS, parseCard, teamSystem } from "@/lib/studio";
import { fakeStudioResponse, studioResponse } from "@/lib/studio-stream";
import { createClient } from "@/lib/supabase/server";
import { loadTeam, teamDossier } from "@/lib/team-data";
import type { ProfileRow } from "@/lib/database.types";

// The team studio: the Head of Production builds the team by talking.
// For heads of production and admins only.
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
  if (!hit(`ask:${user.id}`, 40, 10 * 60_000)) return new Response("That's a lot in a short time. Wait a few minutes.", { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const turns = cleanTurns((body as { messages?: unknown })?.messages);
  if (!turns) return new Response("Say something first.", { status: 400 });

  const team = await loadTeam(supabase, user.id);

  if (aiFake()) {
    const ask = turns[turns.length - 1].content;
    const email = ask.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] ?? "new.person@innocean.eu";
    return fakeStudioResponse([
      { type: "text", text: `Test answer about ${team.people.length} people: ${ask.slice(0, 80)}` },
      { type: "card", card: parseCard("fake-person", "add_person", { full_name: "Nora Neu", email, title: "Producer", company: "INNOCEAN", may_sign_in: true })! },
      { type: "card", card: parseCard("fake-replies", "suggest_replies", { options: ["Who has room?", "Add a freelancer"] })! },
    ]);
  }
  return studioResponse(
    studioStream(teamDossier(team), turns, teamSystem(ASSISTANT_CHARACTER, todayIso()), TEAM_TOOLS, "team_file"),
    (usage) => logAiCall(supabase, user.id, null, "team-studio", usage),
    "team_studio",
  );
}
