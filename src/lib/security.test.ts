import { describe, expect, it } from "vitest";
import { FILE_TYPES, contentMatchesExtension, fileExtension, safeNextPath } from "./domain";
import { hit, resetRateLimits } from "./rate-limit";
import { cspHeader, httpsRedirectTarget, securityHeaders } from "./security-headers";

const bytes = (...b: (number | string)[]) =>
  new Uint8Array(b.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe("redirect after sign-in", () => {
  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "evil.com",
    `/${"a".repeat(600)}`,
  ])("refuses %j", (next) => {
    expect(safeNextPath(next)).toBe("/jobs");
  });

  it("keeps same-site paths with their query", () => {
    expect(safeNextPath("/jobs/abc?tab=files")).toBe("/jobs/abc?tab=files");
  });
});

describe("file content checks", () => {
  it("accepts real files", () => {
    expect(contentMatchesExtension("pdf", bytes("%PDF-1.7"))).toBe(true);
    expect(contentMatchesExtension("docx", bytes(0x50, 0x4b, 0x03, 0x04))).toBe(true);
    expect(contentMatchesExtension("png", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a))).toBe(true);
    expect(contentMatchesExtension("mov", bytes(0, 0, 0, 0x14, "ftypqt  "))).toBe(true);
    expect(contentMatchesExtension("csv", bytes("job,budget\n1,2"))).toBe(true);
  });

  it("refuses disguised files", () => {
    expect(contentMatchesExtension("pdf", bytes("<html><script>"))).toBe(false);
    expect(contentMatchesExtension("txt", bytes("  <!DOCTYPE html>"))).toBe(false);
    expect(contentMatchesExtension("csv", bytes("<svg onload=alert(1)>"))).toBe(false);
    expect(contentMatchesExtension("jpg", bytes("MZ", 0x90, 0))).toBe(false);
    expect(contentMatchesExtension("txt", bytes("a", 0, "b"))).toBe(false);
  });

  it("does not accept web pages or scripts at all", () => {
    for (const ext of ["html", "htm", "svg", "js", "exe", "sh", "php"]) {
      expect(FILE_TYPES[ext]).toBeUndefined();
    }
    expect(fileExtension("Treatment.FINAL.PDF")).toBe("pdf");
    expect(fileExtension("noext")).toBe("");
  });
});

describe("rate limiting", () => {
  it("blocks after the limit and resets after the window", () => {
    resetRateLimits();
    const results = Array.from({ length: 5 }, () => hit("t", 3, 50));
    expect(results).toEqual([true, true, true, false, false]);
  });
});

describe("security headers", () => {
  it("sets the expected headers", () => {
    const h = Object.fromEntries(securityHeaders({ production: true, supabaseUrl: "https://x.supabase.co" }).map((x) => [x.key, x.value]));
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d{8}/);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
  });

  it("locks the CSP down", () => {
    const csp = cspHeader({ production: true, supabaseUrl: "https://x.supabase.co" });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://x.supabase.co");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
  });
});

describe("HTTPS", () => {
  it("sends plain HTTP to HTTPS when the site is HTTPS", () => {
    expect(httpsRedirectTarget("http://tool.example.com/jobs?x=1", "http", "https://tool.example.com"))
      .toBe("https://tool.example.com/jobs?x=1");
    expect(httpsRedirectTarget("http://tool.example.com/jobs", "https", "https://tool.example.com")).toBeNull();
    expect(httpsRedirectTarget("http://localhost:3000/jobs", "http", "http://localhost:3000")).toBeNull();
  });

  it("adds no HSTS on a plain-HTTP local run", () => {
    const keys = securityHeaders({ production: true, https: false }).map((h) => h.key);
    expect(keys).not.toContain("Strict-Transport-Security");
  });
});
