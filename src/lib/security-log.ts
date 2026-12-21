import "server-only";
import { createHash } from "node:crypto";

// Structured security events, one JSON line each, so the hosting
// platform's log search and alerts can pick them up (filter on
// "security_event"). Never log tokens, links or full email addresses.

export type SecurityEvent =
  | "auth.callback_failed"
  | "auth.blocked_address"
  | "auth.rate_limited"
  | "auth.signed_out"
  | "access.denied"
  | "request.bad_origin"
  | "request.rate_limited"
  | "upload.rejected";

// A stable, non-reversible tag for an email or IP, so repeated attempts
// can be grouped without storing the value itself.
export function fingerprint(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const salt = process.env.LOG_HASH_SALT || "innocean-producer-tool";
  return createHash("sha256").update(`${salt}:${value.toLowerCase()}`).digest("hex").slice(0, 16);
}

export function logSecurityEvent(event: SecurityEvent, details: Record<string, unknown> = {}) {
  console.warn(
    JSON.stringify({ security_event: event, at: new Date().toISOString(), ...details }),
  );
}
