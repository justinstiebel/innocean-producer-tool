import "server-only";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { LIMITS, hit } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/security-log";

// Shared by the server actions. Every action checks the signed-in person
// again; the database rules decide what they may change.

export type FormState = { error?: string; ok?: string; values?: Record<string, string> };

// What was typed, so a form that comes back with an error keeps it.
export function typed(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  form.forEach((v, k) => {
    if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  });
  return out;
}

export const uuid = z.string().uuid();

export const TOO_FAST = "You're doing that too often. Wait a minute and try again.";

// The signed-in person, with a per-person cap on how fast they can write.
export async function signedInWriter(limit: { limit: number; windowMs: number } = LIMITS.writesPerUser, bucket = "write") {
  const session = await requireUser();
  if (!hit(`${bucket}:${session.profile.id}`, limit.limit, limit.windowMs)) {
    logSecurityEvent("request.rate_limited", { user: session.profile.id, bucket });
    return { ...session, limited: true as const };
  }
  return { ...session, limited: false as const };
}

// Plain-language errors. Database details stay in the server log.
export function dbError(message: string, context: Record<string, unknown> = {}): string {
  if (/row-level security|permission denied/i.test(message)) {
    logSecurityEvent("access.denied", context);
    return "You don't have permission to do that on this job.";
  }
  if (/duplicate key.*job_number/i.test(message)) return "There’s already a job with that number. Open it from the job list.";
  if (/only one|bids_one_award/i.test(message)) return "Only one bid can be awarded. Change the other one first.";
  if (/belongs to another job/i.test(message)) return "That file belongs to another job.";
  if (/at least one producer/i.test(message)) return "A job needs at least one producer.";
  if (/violates check constraint/i.test(message)) return "One of the fields is too long or not valid.";
  console.error(JSON.stringify({ db_error: message, ...context }));
  return "Something went wrong. Try again, and tell the team if it keeps happening.";
}

