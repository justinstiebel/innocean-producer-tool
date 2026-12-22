import { aiEnabled, aiFake, studioJob } from "@/lib/ai";
import { cleanTurns } from "@/lib/assistant";
import { loadJobContext } from "@/lib/job-context";
import { logAiCall } from "@/lib/job-state";
import { hit } from "@/lib/rate-limit";
import { parseCard } from "@/lib/studio";
import { fakeStudioResponse, studioResponse } from "@/lib/studio-stream";
import { todayIso } from "@/lib/buyouts";
import { createClient } from "@/lib/supabase/server";

// The job studio, streamed as NDJSON events (see studio-stream.ts).
// Only the production side (the job's producers, Head of Production,
// admins) can use it, and it reads the job with their own rights.

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return new Response("Forbidden", { status: 403 });
  if (!aiEnabled()) return new Response("The assistant is switched off on this site.", { status: 503 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return new Response("Sign in again.", { status: 401 });
  if (!hit(`ask:${user.id}`, 40, 10 * 60_000)) return new Response("That's a lot in a short time. Wait a few minutes.", { status: 429 });
  const { data: producerSide } = await supabase.rpc("can_edit_job", { p_job_id: id });
  if (!producerSide) return new Response("Not found", { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const turns = cleanTurns((body as { messages?: unknown })?.messages);
  if (!turns) return new Response("Say something first.", { status: 400 });

  const ctx = await loadJobContext(supabase, id, true);
  if (!ctx) return new Response("Not found", { status: 404 });

  if (aiFake()) {
    const ask = turns[turns.length - 1].content.slice(0, 80);
    if (/\binvite\b/i.test(ask)) {
      const email = turns[turns.length - 1].content.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0];
      return fakeStudioResponse([
        { type: "text", text: "Here is the vendor, ready for the Vendors tab." },
        { type: "card", card: parseCard("fake-vendor", "add_vendor", { company: "Polar Pictures", content_type: "photo", status: "invited", contact_email: email, leads: [{ name: "Ines Licht", role: "Photographer" }], why: "Test card" })! },
        { type: "card", card: parseCard("fake-replies", "suggest_replies", { options: ["Draft the invitation", "Who else could pitch?"] })! },
      ]);
    }
    return fakeStudioResponse([
      { type: "text", text: `Test answer about ${ctx.job.title}: ${ask}` },
      { type: "card", card: parseCard("fake-facts", "show_facts", { facts: [{ label: "Bids in", value: "2 of 3", tone: "warn" }, { label: "Next date", value: "in 4 days" }] })! },
      { type: "card", card: parseCard("fake-date", "add_date", { kind: "meeting", title: "Studio test meeting", date: "2027-02-10", start_time: "10:00", end_time: "11:00", why: "Test card" })! },
      { type: "card", card: parseCard("fake-replies", "suggest_replies", { options: ["What is missing?", "Plan the shoot"] })! },
    ]);
  }

  return studioResponse(studioJob(ctx.dossier, turns, todayIso()), (usage) => logAiCall(supabase, user.id, id, "ask", usage), "studio");
}
