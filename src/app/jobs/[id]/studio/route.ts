import { aiEnabled, aiFake, studioJob } from "@/lib/ai";
import { cleanTurns } from "@/lib/assistant";
import { loadJobContext } from "@/lib/job-context";
import { logAiCall } from "@/lib/job-state";
import { hit } from "@/lib/rate-limit";
import { parseCard, type Card } from "@/lib/studio";
import { todayIso } from "@/lib/buyouts";
import { createClient } from "@/lib/supabase/server";

// The job studio. Streams newline-separated JSON events:
//   {"type":"text","text":"..."}   part of the answer
//   {"type":"card","card":{...}}   a change the producer can confirm
// Only the production side (the job's producers, Head of Production,
// admins) can use it, and it reads the job with their own rights.

type Event = { type: "text"; text: string } | { type: "card"; card: Card };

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

  const encoder = new TextEncoder();
  const line = (e: Event) => encoder.encode(JSON.stringify(e) + "\n");
  const headers = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

  if (aiFake()) {
    const ask = turns[turns.length - 1].content.slice(0, 80);
    const events: Event[] = [
      { type: "text", text: `Test answer about ${ctx.job.title}: ${ask}` },
      { type: "card", card: parseCard("fake-date", "add_date", { kind: "meeting", title: "Studio test meeting", date: "2027-02-10", start_time: "10:00", end_time: "11:00", why: "Test card" })! },
      { type: "card", card: parseCard("fake-replies", "suggest_replies", { options: ["What is missing?", "Plan the shoot"] })! },
    ];
    return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", { headers });
  }

  const stream = studioJob(ctx.dossier, turns, todayIso());
  const out = new ReadableStream<Uint8Array>({
    start(controller) {
      stream.on("text", (delta) => controller.enqueue(line({ type: "text", text: delta })));
      stream.on("contentBlock", (block) => {
        if (block.type !== "tool_use") return;
        const card = parseCard(block.id, block.name, block.input);
        if (card) controller.enqueue(line({ type: "card", card }));
      });
      stream
        .finalMessage()
        .then(async (message) => {
          if (message.stop_reason === "refusal") controller.enqueue(line({ type: "text", text: "\n\n(The assistant couldn't answer that one.)" }));
          await logAiCall(supabase, user.id, id, "ask", message.usage);
          controller.close();
        })
        .catch((error: unknown) => {
          console.error(JSON.stringify({ ai_error: "studio", message: String(error) }));
          controller.enqueue(line({ type: "text", text: "\n\n(The assistant didn't answer. Try again in a minute.)" }));
          controller.close();
        });
    },
    cancel() {
      stream.abort();
    },
  });
  return new Response(out, { headers });
}
