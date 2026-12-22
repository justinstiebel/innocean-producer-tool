import { z } from "zod";
import { STATUSES, STATUS_LABELS } from "@/lib/domain";
import { TIMING_KINDS } from "@/lib/timings";
import { CONTENT_TYPES, LEAD_STATUSES, VENDOR_STATUSES } from "@/lib/vendors";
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
  show_facts: z.object({
    title: opt(z.string().max(80)),
    facts: z
      .array(
        z.object({
          label: z.string().min(1).max(60),
          value: z.string().min(1).max(40),
          tone: z.enum(["good", "warn", "bad", "plain"]).nullish().transform((v) => v ?? "plain"),
          href: opt(z.string().regex(/^\/[\w\-/?=&#.]*$/).max(200)),
        }),
      )
      .min(1)
      .max(6),
  }),
  add_person: z.object({
    full_name: z.string().min(1).max(200),
    email: z.string().email().max(254),
    title: opt(z.string().max(120)),
    company: opt(z.string().max(120)),
    may_sign_in: z.boolean().nullish().transform((v) => v ?? true),
    why: opt(z.string().max(400)),
  }),
  add_vendor: z.object({
    company: z.string().min(1).max(120),
    content_type: z.enum(CONTENT_TYPES).nullish().transform((v) => v ?? "film"),
    status: opt(z.enum(VENDOR_STATUSES)),
    contact_name: opt(z.string().max(120)),
    contact_email: opt(z.string().email().max(254)),
    leads: z
      .array(z.object({ name: z.string().min(1).max(120), role: z.string().min(1).max(60), status: z.enum(LEAD_STATUSES).nullish().transform((v) => v ?? "proposed") }))
      .max(10)
      .nullish()
      .transform((v) => v ?? []),
    why: opt(z.string().max(400)),
  }),
  add_freelancer: z.object({
    name: z.string().min(1).max(200),
    email: opt(z.string().email().max(254)),
    buy_rate: z.number().nonnegative().max(99999),
    sell_rate: z.number().nonnegative().max(99999),
    why: opt(z.string().max(400)),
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
      case "show_facts":
        return "";
      case "add_person":
        return `add ${card.input.full_name} (${card.input.email}) to the people list`;
      case "add_vendor":
        return `vendor ${card.input.company} (${card.input.content_type}${card.input.status ? `, ${card.input.status}` : ""})${card.input.leads.length ? ` with ${card.input.leads.map((l) => `${l.role} ${l.name}`).join(", ")}` : ""}`;
      case "add_freelancer":
        return `add freelancer ${card.input.name}, buy ${card.input.buy_rate} / sell ${card.input.sell_rate} a day`;
    }
  })();
  if (!what) return "";
  const verb = state === "proposed" ? "Proposed" : state === "done" ? "Confirmed" : "Skipped";
  return `[${verb}: ${what}]`;
}

// Tool definitions for Claude. The tools never run on Claude's side: each
// call is shown to the producer as a card.
const SHOW_FACTS_TOOL = {
  name: "show_facts",
  description:
    "Show numbers, statuses or a short comparison as tiles instead of writing them out: up to six label/value pairs, each with a tone (good, warn, bad, plain). Use it whenever an answer has figures, dates, counts or a list of things. Values are very short (e.g. '€146k', '3 of 3', 'in 4 days'). href may link a tile to a page in the tool, e.g. /jobs/<id>/bids.",
  input_schema: {
    type: "object" as const,
    properties: {
      title: { type: "string" },
      facts: {
        type: "array",
        maxItems: 6,
        items: {
          type: "object",
          properties: {
            label: { type: "string" },
            value: { type: "string" },
            tone: { type: "string", enum: ["good", "warn", "bad", "plain"] },
            href: { type: "string" },
          },
          required: ["label", "value"],
        },
      },
    },
    required: ["facts"],
  },
};

const SUGGEST_TOOL = {
  name: "suggest_replies",
  description: "Offer two or three short next steps the person can tap to continue (each under six words). Call it at the end of every answer.",
  input_schema: {
    type: "object" as const,
    properties: { options: { type: "array", items: { type: "string" }, maxItems: 3 } },
    required: ["options"],
  },
};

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
    name: "add_vendor",
    description:
      "Propose adding or updating a vendor on the job's Vendors tab: a company considered or invited to pitch, its contact, and the creative leads it puts forward (director for film, photographer for photo, creative director for social or digital, and so on). The same company and content type is updated, never doubled, so use it also to mark a vendor invited, accepted or not this time, or a lead accepted. Never invent an email.",
    input_schema: {
      type: "object" as const,
      properties: {
        company: { type: "string" },
        content_type: { type: "string", enum: CONTENT_TYPES },
        status: { type: "string", enum: VENDOR_STATUSES, description: "considering, invited (to pitch), accepted, not_this_time" },
        contact_name: { type: "string" },
        contact_email: { type: "string" },
        leads: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            properties: { name: { type: "string" }, role: { type: "string", description: "e.g. Director, Photographer, Creative director, DoP" }, status: { type: "string", enum: LEAD_STATUSES } },
            required: ["name", "role"],
          },
        },
        why: { type: "string" },
      },
      required: ["company"],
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
  SHOW_FACTS_TOOL,
  SUGGEST_TOOL,
];

// The overview studio: questions over every job; figures as tiles.
export const PORTFOLIO_TOOLS = [SHOW_FACTS_TOOL, SUGGEST_TOOL];

// The team studio: the Head of Production builds the team by talking.
export const TEAM_TOOLS = [
  {
    name: "add_person",
    description:
      "Propose adding someone to the people list (staff, partners, client contacts), so they can be put on any job's team. Use when the person names someone to add. Ask for the email if it is missing; never invent one.",
    input_schema: {
      type: "object" as const,
      properties: {
        full_name: { type: "string" },
        email: { type: "string" },
        title: { type: "string", description: "Job title, e.g. 'Senior Producer'" },
        company: { type: "string" },
        may_sign_in: { type: "boolean", description: "Whether they may sign in to the tool. Default true for INNOCEAN staff." },
        why: { type: "string" },
      },
      required: ["full_name", "email"],
    },
  },
  {
    name: "add_freelancer",
    description:
      "Propose adding a freelance producer with their day rates: buy rate (what the agency pays) and sell rate (what the client is charged), net, per day. Ask for the rates if they are missing; never invent them.",
    input_schema: {
      type: "object" as const,
      properties: {
        name: { type: "string" },
        email: { type: "string" },
        buy_rate: { type: "number" },
        sell_rate: { type: "number" },
        why: { type: "string" },
      },
      required: ["name", "buy_rate", "sell_rate"],
    },
  },
  SHOW_FACTS_TOOL,
  SUGGEST_TOOL,
];

// How every studio talks: almost no prose; tiles and cards carry the content.
export const VISUAL_RULES = `How to answer (a person in flow on a phone or a laptop, talking, not reading a report):
- Talk like a producer next to them: plain sentences, as long as the answer needs. Never answer with a list of everything, no headings, no bullet lists, no bold. Lead with what matters most and leave out the rest; offer it as a next step instead.
- When an answer has figures, dates, counts or statuses, put the key ones (up to six) into show_facts tiles instead of listing them in text.
- Anything that should change in the tool is a card, never a description.
- Be eager: always offer the next move. End every answer with suggest_replies.`;

export function studioSystem(character: string, today: string): string {
  return `${character.replace(
    /You cannot change anything in the tool;[^\n]*/,
    "You can change the job only by proposing cards (tools). Each card is shown to the producer, who shapes it and taps to confirm; only then does anything change.",
  )}

You are in the job's studio: one conversation where the producer runs the job with you.
${VISUAL_RULES}
- When something should be added or changed in the tool (a date, an agency line, the next stage), do not describe it: propose it as a card. One card per change, at most four cards per answer.
- When the producer needs to write to someone, use draft_message instead of writing the draft in text.
- When the producer names a vendor, a contact or a creative lead (director, photographer, creative director...), propose add_vendor. Vendors are optional when a job opens; ask for what is missing only when it matters now.
- Lines in [brackets] in the conversation record cards you proposed and what the producer did with them.
Today is ${today}. Dates and times are Europe/Berlin.`;
}

export function teamSystem(character: string, today: string): string {
  return `${character.replace(/You cannot change anything in the tool;[^\n]*/, "")}

You are in the team studio of the production department, with the Head of Production or an admin. Together you build and look after the team: staff producers, partners and freelance producers. They tell you about people in their own words; you turn that into cards (add_person, add_freelancer) they confirm with a tap. You can also answer who is loaded or free, from the team file.
${VISUAL_RULES}
- One card per person. If an email or a day rate is missing, ask for it in one short question, with suggest_replies.
- Never invent an email address or a rate.
- Lines in [brackets] record cards you proposed and what happened to them.
Today is ${today}.`;
}
