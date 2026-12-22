import { z } from "zod";
import { STATUSES, STATUS_LABELS } from "@/lib/domain";
import { TIMING_KINDS } from "@/lib/timings";
import type { JobStatus, TimingKind } from "@/lib/database.types";

// The job studio: the producer and the assistant work the job in one
// conversation. The assistant proposes changes as cards; nothing changes
// until the producer taps to confirm, and then the normal, permission-checked
// actions run as that producer.

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullish().transform((v) => v ?? undefined);

export const cardSchemas = {
  add_date: z.object({
    kind: z.enum(TIMING_KINDS as [TimingKind, ...TimingKind[]]),
    title: z.string().min(1).max(160),
    date: day,
    end_date: opt(day),
    start_time: opt(time),
    end_time: opt(time),
    location: opt(z.string().max(200)),
    why: opt(z.string().max(400)),
  }),
  add_cost_line: z.object({
    label: z.string().min(1).max(200),
    kind: z.enum(["markup", "fee", "cost"]),
    quantity: z.number().positive().max(99999),
    unit: z.enum(["flat", "day", "hour", "item"]),
    rate: z.number().nonnegative().max(100_000_000),
    why: opt(z.string().max(400)),
  }),
  move_stage: z.object({
    to: z.enum(STATUSES as [JobStatus, ...JobStatus[]]),
    why: opt(z.string().max(400)),
  }),
  draft_message: z.object({
    to: z.string().min(1).max(120),
    subject: opt(z.string().max(200)),
    body: z.string().min(1).max(4000),
  }),
  suggest_replies: z.object({
    options: z.array(z.string().min(1).max(80)).min(1).max(3),
  }),
} as const;

export type CardName = keyof typeof cardSchemas;
export type CardInput<N extends CardName> = z.infer<(typeof cardSchemas)[N]>;
export type Card = { [N in CardName]: { id: string; name: N; input: CardInput<N> } }[CardName];

export function parseCard(id: string, name: string, input: unknown): Card | null {
  if (!(name in cardSchemas)) return null;
  const parsed = cardSchemas[name as CardName].safeParse(input);
  return parsed.success ? ({ id, name, input: parsed.data } as Card) : null;
}

// One line per card, kept in the conversation so the assistant remembers
// what it proposed and what the producer did with it.
export function cardNote(card: Card, state: "proposed" | "done" | "skipped"): string {
  const what = (() => {
    switch (card.name) {
      case "add_date":
        return `date "${card.input.title}" on ${card.input.date}${card.input.end_date ? ` to ${card.input.end_date}` : ""}`;
      case "add_cost_line":
        return `agency line "${card.input.label}" ${card.input.quantity} x ${card.input.rate} (${card.input.unit}, ${card.input.kind})`;
      case "move_stage":
        return `move the job to ${STATUS_LABELS[card.input.to]}`;
      case "draft_message":
        return `draft to ${card.input.to}`;
      case "suggest_replies":
        return "";
    }
  })();
  if (!what) return "";
  const verb = state === "proposed" ? "Proposed" : state === "done" ? "Producer confirmed" : "Producer skipped";
  return `[${verb}: ${what}]`;
}

// Tool definitions for Claude. The tools never run on Claude's side: each
// call is shown to the producer as a card.
export const STUDIO_TOOLS = [
  {
    name: "add_date",
    description:
      "Propose a date for the job's timings (meeting, review, deadline, shoot, delivery, other). Use when the producer mentions or agrees a date, or when the plan needs one that is missing. Dates are in Europe/Berlin. Leave the times out for an all-day date. A multi-day shoot is one card with end_date.",
    input_schema: {
      type: "object" as const,
      properties: {
        kind: { type: "string", enum: TIMING_KINDS },
        title: { type: "string", description: "Short name, e.g. 'Shoot, day 1-3' or 'PPM with client'" },
        date: { type: "string", description: "YYYY-MM-DD" },
        end_date: { type: "string", description: "YYYY-MM-DD, for a run of days" },
        start_time: { type: "string", description: "HH:MM, 24h" },
        end_time: { type: "string", description: "HH:MM, 24h" },
        location: { type: "string" },
        why: { type: "string", description: "One short sentence: where this came from or why it is needed" },
      },
      required: ["kind", "title", "date"],
    },
  },
  {
    name: "add_cost_line",
    description:
      "Propose an agency line for the job's bottom line: a markup or fee the agency earns, or a cost the agency passes through. Quantity times rate. Use only units flat, day, hour or item.",
    input_schema: {
      type: "object" as const,
      properties: {
        label: { type: "string" },
        kind: { type: "string", enum: ["markup", "fee", "cost"], description: "markup and fee are agency revenue; cost is passed through" },
        quantity: { type: "number" },
        unit: { type: "string", enum: ["flat", "day", "hour", "item"] },
        rate: { type: "number", description: "Net, in the job's currency" },
        why: { type: "string" },
      },
      required: ["label", "kind", "quantity", "unit", "rate"],
    },
  },
  {
    name: "move_stage",
    description: "Propose moving the job to another stage of the flow, when what moves it on has happened.",
    input_schema: {
      type: "object" as const,
      properties: { to: { type: "string", enum: STATUSES }, why: { type: "string" } },
      required: ["to"],
    },
  },
  {
    name: "draft_message",
    description: "Write a message the producer can send (to a vendor, the client, the team). The producer copies or opens it in their own mail; nothing is sent from here.",
    input_schema: {
      type: "object" as const,
      properties: {
        to: { type: "string", description: "Who it is for, by role or company, e.g. 'North Films, EP'" },
        subject: { type: "string" },
        body: { type: "string" },
      },
      required: ["to", "body"],
    },
  },
  {
    name: "suggest_replies",
    description: "Offer two or three short next steps the producer can tap to continue (each under six words). Call it at the end of every answer.",
    input_schema: {
      type: "object" as const,
      properties: { options: { type: "array", items: { type: "string" }, maxItems: 3 } },
      required: ["options"],
    },
  },
];

export function studioSystem(character: string, today: string): string {
  return `${character.replace(
    /You cannot change anything in the tool;[^\n]*/,
    "You can change the job only by proposing cards (tools). Each card is shown to the producer, who shapes it and taps to confirm; only then does anything change.",
  )}

You are in the job's studio: one conversation where the producer runs the job with you. This is a phone-first screen, so keep text very short: one to three sentences, or up to four bullet points. Never write long reports.
- When something should be added or changed in the tool (a date, an agency line, the next stage), do not describe it: propose it as a card. One card per change, at most four cards per answer.
- When the producer needs to write to someone, use draft_message instead of writing the draft in text.
- Lines in [brackets] in the conversation record cards you proposed and what the producer did with them.
- End every answer with suggest_replies: two or three short, specific next steps.
Today is ${today}. Dates and times are Europe/Berlin.`;
}
