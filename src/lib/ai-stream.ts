import "server-only";
import type { askJob } from "@/lib/ai";
import type { Usage } from "@/lib/assistant";

// Turns a Claude message stream into a plain-text HTTP response, and calls
// onDone with the usage once it has finished.
export function textResponse(stream: ReturnType<typeof askJob>, onDone: (usage: Usage) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    start(controller) {
      stream.on("text", (delta) => controller.enqueue(encoder.encode(delta)));
      stream
        .finalMessage()
        .then(async (message) => {
          if (message.stop_reason === "refusal") controller.enqueue(encoder.encode("\n\n(The assistant couldn't answer that one.)"));
          await onDone(message.usage);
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
