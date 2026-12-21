import { aiEnabled, aiFake, askJob } from "@/lib/ai";
import { cleanTurns } from "@/lib/assistant";
import { loadJobContext } from "@/lib/job-context";
import { logAiCall } from "@/lib/job-state";
import { hit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

// "Ask this job": streams the assistant's answer as plain text. The job file
// is read with the person's own rights, so they can only ask about what they
// can see; cost questions need cost rights.

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  // Same-site requests only.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return new Response("Forbidden", { status: 403 });
  if (!aiEnabled()) return new Response("The assistant is switched off on this site.", { status: 503 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return new Response("Sign in again.", { status: 401 });
  if (!hit(`ask:${user.id}`, 30, 10 * 60_000)) return new Response("That's a lot of questions in a short time. Wait a few minutes.", { status: 429 });

  // The assistant is for the production side only: the job's producers,
  // Head of Production and admins. Account, creative and clients never see it.
  const { data: producerSide } = await supabase.rpc("can_edit_job", { p_job_id: id });
  if (!producerSide) return new Response("Not found", { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const turns = cleanTurns((body as { messages?: unknown })?.messages);
  if (!turns) return new Response("Ask a question.", { status: 400 });

  const ctx = await loadJobContext(supabase, id, true);
  if (!ctx) return new Response("Not found", { status: 404 });

  if (aiFake()) {
    return new Response(`Test answer about ${ctx.job.title}: ${turns[turns.length - 1].content.slice(0, 80)}`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const stream = askJob(ctx.dossier, turns);
  const encoder = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    start(controller) {
      stream.on("text", (delta) => controller.enqueue(encoder.encode(delta)));
      stream
        .finalMessage()
        .then(async (message) => {
          if (message.stop_reason === "refusal") controller.enqueue(encoder.encode("\n\n(The assistant couldn't answer that one.)"));
          await logAiCall(supabase, user.id, id, "ask", message.usage);
          controller.close();
        })
        .catch((error: unknown) => {
          console.error(JSON.stringify({ ai_error: "ask", message: String(error) }));
          controller.enqueue(encoder.encode("\n\n(The assistant didn't answer. Try again in a minute.)"));
          controller.close();
        });
    },
    cancel() {
      stream.abort();
    },
  });
  return new Response(out, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
