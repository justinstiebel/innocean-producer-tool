import "server-only";
import { headers } from "next/headers";

// Fixed-window counters held in memory. This slows down a single
// attacker hitting one server instance; Supabase Auth's own per-IP
// limits sit behind it for sign-in, and a shared store (e.g. Upstash
// Redis) should replace this if the app runs on many instances.

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

export function hit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  let w = windows.get(key);
  if (!w || w.resetAt <= now) {
    if (windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    w = { count: 0, resetAt: now + windowMs };
    windows.set(key, w);
  }
  w.count += 1;
  return w.count <= limit;
}

// Test helper.
export function resetRateLimits() {
  windows.clear();
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-real-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export const LIMITS = {
  // Sign-in links: per address and per network.
  magicLinkPerEmail: { limit: 3, windowMs: 10 * 60_000 },
  signInPerIp: { limit: 20, windowMs: 10 * 60_000 },
  // Anything that changes data, per person.
  writesPerUser: { limit: 120, windowMs: 60_000 },
  uploadsPerUser: { limit: 60, windowMs: 10 * 60_000 },
} as const;
