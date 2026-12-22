import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { BRIEF_TEXT_SYSTEM, briefTextPrompt } from "@/lib/briefs";
import { BUYOUT_SCAN_SYSTEM, buyoutScanPrompt, buyoutScanSchema, type BuyoutScan, type ScanInput } from "@/lib/buyout-scan";
import { z } from "zod";
import { ASK_SYSTEM, ASSISTANT_CHARACTER, JOB_CHECK_SYSTEM, type ChatTurn, type Usage } from "@/lib/assistant";
import { STUDIO_TOOLS, studioSystem } from "@/lib/studio";

import { jobCheckSchema, type CheckItem, type JobCheck } from "@/lib/job-checks";
import { OVERVIEW_SYSTEM, overviewPrompt, type JobFacts } from "@/lib/overview";
import { SUMMARY_SYSTEM, summaryPrompt, treatmentSummarySchema, type TreatmentSummary } from "@/lib/treatments";

// Claude runs on the server only. With no ANTHROPIC_API_KEY set the AI
// features stay switched off and the app offers the manual route instead.

export const MODEL = "claude-opus-5-5";
export const AI_MAX_PDF_BYTES = 30 * 1024 * 1024; // the API takes requests up to 32 MB

export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY) || aiFake();
}

// For local end-to-end tests only: canned answers instead of calling Claude.
// Never on in a production build.
export function aiFake(): boolean {
  return process.env.AI_FAKE === "1" && process.env.NODE_ENV !== "production";
}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 5 * 60_000 });
  return client;
}

export type SummaryResult = { summary: TreatmentSummary } | { error: string };

export async function summarizeTreatmentPdf(input: {
  pdf: Uint8Array;
  vendor: string;
  creativeBrief?: string | null;
  productionBrief?: string | null;
}): Promise<SummaryResult> {
  if (!aiEnabled()) return { error: "AI summaries are switched off on this site." };
  if (input.pdf.byteLength > AI_MAX_PDF_BYTES) return { error: "That PDF is over 30 MB. Export a lighter version and upload it again." };

  try {
    const response = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(treatmentSummarySchema) },
      system: SUMMARY_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.pdf).toString("base64") },
            },
            { type: "text", text: summaryPrompt(input) },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") return { error: "The summary couldn't be written for this file. Write it by hand instead." };
    if (response.stop_reason === "max_tokens") return { error: "The treatment is too long to summarise in one go." };
    const parsed = response.parsed_output ? treatmentSummarySchema.safeParse(response.parsed_output) : null;
    if (!parsed?.success) return { error: "The summary came back incomplete. Try again." };
    return { summary: parsed.data };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { error: "The AI service is busy. Try again in a minute." };
    if (error instanceof Anthropic.BadRequestError) {
      console.error(JSON.stringify({ ai_error: "bad_request", message: error.message }));
      return { error: "That PDF couldn't be read. Check it opens, or write the summary by hand." };
    }
    if (error instanceof Anthropic.APIError) {
      console.error(JSON.stringify({ ai_error: error.status, message: error.message }));
      return { error: "The AI service didn't answer. Try again later." };
    }
    console.error(JSON.stringify({ ai_error: "unknown", message: String(error) }));
    return { error: "Something went wrong writing the summary. Try again." };
  }
}

export type BriefTextResult = { text: string } | { error: string };

// Reads an uploaded brief PDF and writes it out as clean text, faithfully.
export async function briefPdfToText(pdf: Uint8Array, kindLabel: string): Promise<BriefTextResult> {
  if (!aiEnabled()) return { error: "AI reading is switched off on this site." };
  if (pdf.byteLength > AI_MAX_PDF_BYTES) return { error: "That PDF is over 30 MB, too big to read automatically." };
  try {
    const response = await anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: BRIEF_TEXT_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") } },
            { type: "text", text: briefTextPrompt(kindLabel) },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") return { error: "The text couldn't be read out of this file." };
    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => (b as { text: string }).text)
      .join("\n")
      .trim();
    if (!text) return { error: "No text came back from the file." };
    return { text: text.slice(0, 60000) };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { error: "The AI service is busy. Try again in a minute." };
    if (error instanceof Anthropic.APIError) {
      console.error(JSON.stringify({ ai_error: error.status, message: error.message, task: "brief_text" }));
      return { error: "The file couldn't be read automatically." };
    }
    console.error(JSON.stringify({ ai_error: "unknown", message: String(error), task: "brief_text" }));
    return { error: "The file couldn't be read automatically." };
  }
}

const jobStatusSchema = z.object({
  jobs: z.array(z.object({ id: z.string(), summary: z.string() })),
});

export type JobStatusResult = { summaries: Map<string, string> } | { error: string };

// One request for the whole board: a short, factual status line per job.
export async function summarizeJobs(jobs: (JobFacts & { flags: string[] })[], today: string): Promise<JobStatusResult> {
  if (!aiEnabled()) return { error: "AI summaries are switched off on this site." };
  if (!jobs.length) return { summaries: new Map() };
  try {
    const response = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(jobStatusSchema) },
      system: OVERVIEW_SYSTEM,
      messages: [{ role: "user", content: overviewPrompt(jobs, today) }],
    });
    if (response.stop_reason === "refusal") return { error: "The summaries couldn't be written. Try again later." };
    const parsed = response.parsed_output ? jobStatusSchema.safeParse(response.parsed_output) : null;
    if (!parsed?.success) return { error: "The summaries came back incomplete. Try again." };
    const ids = new Set(jobs.map((j) => j.id));
    return { summaries: new Map(parsed.data.jobs.filter((j) => ids.has(j.id) && j.summary.trim()).map((j) => [j.id, j.summary.trim().slice(0, 1200)])) };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { error: "The AI service is busy. Try again in a minute." };
    if (error instanceof Anthropic.APIError) {
      console.error(JSON.stringify({ ai_error: error.status, message: error.message, task: "job_status" }));
      return { error: "The AI service didn't answer. Try again later." };
    }
    console.error(JSON.stringify({ ai_error: "unknown", message: String(error), task: "job_status" }));
    return { error: "Something went wrong writing the summaries. Try again." };
  }
}

export type BuyoutScanResult = { scan: BuyoutScan } | { error: string };

// Reads a bid (the PDF when there is one, plus the figures entered) and marks
// each line as a buyout, not a buyout, or unsure.
export async function findBuyoutsInBid(pdf: Uint8Array | null, input: ScanInput): Promise<BuyoutScanResult> {
  if (!aiEnabled()) return { error: "AI reading is switched off on this site." };
  if (pdf && pdf.byteLength > AI_MAX_PDF_BYTES) return { error: "That bid PDF is over 30 MB, too big to read automatically." };
  if (aiFake()) {
    return {
      scan: {
        lines: [
          { line: "Music licence, 12 months, all media, Europe", verdict: "buyout", reason: "Test: music licence with a term.", kind: "music", name: "Main track", holder: null, media: ["all"], territories: "Europe", term_months: 12, starts_on: null, ends_on: null, fee: 9000, renewal_terms: null, replaces_buyout_id: null },
          { line: "Catering", verdict: "not_buyout", reason: "Test.", kind: "other", name: "Catering", holder: null, media: [], territories: null, term_months: null, starts_on: null, ends_on: null, fee: null, renewal_terms: null, replaces_buyout_id: null },
        ],
      },
    };
  }
  const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  if (pdf) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") } });
  content.push({ type: "text", text: buyoutScanPrompt({ ...input, hasFile: Boolean(pdf) }) });
  try {
    const response = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(buyoutScanSchema) },
      system: BUYOUT_SCAN_SYSTEM,
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") return { error: "The bid couldn't be read for buyouts. Flag the lines yourself." };
    const parsed = response.parsed_output ? buyoutScanSchema.safeParse(response.parsed_output) : null;
    if (!parsed?.success) return { error: "The reading came back incomplete. Try again." };
    return { scan: parsed.data };
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { error: "The AI service is busy. Try again in a minute." };
    if (error instanceof Anthropic.APIError) {
      console.error(JSON.stringify({ ai_error: error.status, message: error.message, task: "buyout_scan" }));
      return { error: "The bid couldn't be read automatically." };
    }
    console.error(JSON.stringify({ ai_error: "unknown", message: String(error), task: "buyout_scan" }));
    return { error: "The bid couldn't be read automatically." };
  }
}

export type JobCheckResult = { check: JobCheck; usage: Usage } | { error: string };

// The producer's read of one job: summary plus what the fixed rules missed.
export async function checkJob(dossier: string, ruleItems: CheckItem[]): Promise<JobCheckResult> {
  if (!aiEnabled()) return { error: "AI is switched off on this site." };
  if (aiFake()) {
    return {
      check: {
        summary: "Test read: the job is moving; settle the shoot plan next.",
        items: [{ key: "night-shoot", role: "architect", severity: "soon", area: "treatments", title: "Treatment needs a night shoot the bid doesn't price", detail: "Test item.", action: "Ask the production company to price it." }],
      },
      usage: { input_tokens: 1000, output_tokens: 100 },
    };
  }
  const fixed = ruleItems.length ? ruleItems.map((i) => `- ${i.title}`).join("\n") : "- none";
  try {
    const response = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(jobCheckSchema) },
      system: [{ type: "text", text: JOB_CHECK_SYSTEM }],
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: `<job_file>\n${dossier}\n</job_file>`, cache_control: { type: "ephemeral" } },
            { type: "text", text: `Fixed checks already raised (don't repeat these):\n${fixed}\n\nWrite the read.` },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") return { error: "The assistant couldn't read this job." };
    const parsed = response.parsed_output ? jobCheckSchema.safeParse(response.parsed_output) : null;
    if (!parsed?.success) return { error: "The read came back incomplete. Try again." };
    return { check: parsed.data, usage: response.usage };
  } catch (error) {
    return { error: aiErrorText(error, "job_check") };
  }
}

function aiErrorText(error: unknown, task: string): string {
  if (error instanceof Anthropic.RateLimitError) return "The AI service is busy. Try again in a minute.";
  if (error instanceof Anthropic.APIError) {
    console.error(JSON.stringify({ ai_error: error.status, message: error.message, task }));
    return "The AI service didn't answer. Try again later.";
  }
  console.error(JSON.stringify({ ai_error: "unknown", message: String(error), task }));
  return "Something went wrong. Try again.";
}

// Answers a question about one job, streamed as it is written.
export function askJob(dossier: string, turns: ChatTurn[], system: string = ASK_SYSTEM, tag = "job_file") {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = turns.map((t, i) =>
    i === 0
      ? {
          role: "user",
          content: [
            { type: "text", text: `<${tag}>\n${dossier}\n</${tag}>`, cache_control: { type: "ephemeral" } },
            { type: "text", text: t.content },
          ],
        }
      : { role: t.role, content: t.content },
  );
  return anthropic().beta.messages.stream({
    model: MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: [{ type: "text", text: system }],
    messages,
  });
}

// A studio conversation: the file, plus tools the assistant uses to propose
// cards. The tools never run here: the stream ends at the first round of
// calls and each call is shown to the person to confirm.
export function studioStream(dossier: string, turns: ChatTurn[], system: string, tools: readonly unknown[], tag = "job_file") {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = turns.map((t, i) =>
    i === 0
      ? {
          role: "user",
          content: [
            { type: "text", text: `<${tag}>\n${dossier}\n</${tag}>`, cache_control: { type: "ephemeral" } },
            { type: "text", text: t.content },
          ],
        }
      : { role: t.role, content: t.content },
  );
  return anthropic().beta.messages.stream({
    model: MODEL,
    max_tokens: 6000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    tools: tools as unknown as Anthropic.Beta.Messages.BetaTool[],
    tool_choice: { type: "auto" },
    messages,
  });
}

export function studioJob(dossier: string, turns: ChatTurn[], today: string) {
  return studioStream(dossier, turns, studioSystem(ASSISTANT_CHARACTER, today), STUDIO_TOOLS);
}
