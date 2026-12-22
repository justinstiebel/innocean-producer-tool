import "server-only";
import type { studioStream } from "@/lib/ai";
import { parseCard, type Card } from "@/lib/studio";
import type { Usage } from "@/lib/assistant";

// Studio answers go to the browser as newline-separated JSON events:
//   {"type":"text","text":"..."}   part of the answer
//   {"type":"card","card":{...}}   a change the person can confirm, or tiles
export type StudioEvent = { type: "text"; text: string } | { type: "card"; card: Card };

const HEADERS = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function fakeStudioResponse(events: StudioEvent[]): Response {
  return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", { headers: HEADERS });
}

export function studioResponse(stream: ReturnType<typeof studioStream>, onDone: (usage: Usage) => Promise<unknown>, task: string): Response {
  const encoder = new TextEncoder();
  const line = (e: StudioEvent) => encoder.encode(JSON.stringify(e) + "\n");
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
          await onDone(message.usage as Usage);
          controller.close();
        })
        .catch((error: unknown) => {
          console.error(JSON.stringify({ ai_error: task, message: String(error) }));
          controller.enqueue(line({ type: "text", text: "\n\n(The assistant didn't answer. Try again in a minute.)" }));
          controller.close();
        });
    },
    cancel() {
      stream.abort();
    },
  });
  return new Response(out, { headers: HEADERS });
}
