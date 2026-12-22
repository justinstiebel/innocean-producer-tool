import { describe, expect, it } from "vitest";
import {
  canDeleteJob,
  canEditJob,
  describeAudit,
  formatBytes,
  formatMoney,
  parseAmount,
  readJobForm,
  safeFileName,
  safeNextPath,
  storagePath,
  uploadableKinds,
} from "./domain";

describe("permissions", () => {
  it("lets producers and admins edit", () => {
    expect(canEditJob({ role: "producer", isAdmin: false })).toBe(true);
    expect(canEditJob({ role: null, isAdmin: true })).toBe(true);
    expect(canEditJob({ role: "account", isAdmin: false })).toBe(false);
    expect(canEditJob({ role: "creative", isAdmin: false })).toBe(false);
  });

  it("lets only admins delete jobs", () => {
    expect(canDeleteJob({ role: "producer", isAdmin: false })).toBe(false);
    expect(canDeleteJob({ role: null, isAdmin: true })).toBe(true);
  });

  it("limits what creatives and accounts upload", () => {
    expect(uploadableKinds({ role: "creative", isAdmin: false })).toEqual(["creative_brief", "script"]);
    expect(uploadableKinds({ role: "account", isAdmin: false })).toEqual(["client_brief"]);
    expect(uploadableKinds({ role: "producer", isAdmin: false })).toContain("bid");
  });
});

describe("parseAmount", () => {
  it.each([
    ["250000", 250000],
    ["250.000", 250000],
    ["250,000", 250000],
    ["250.000,50", 250000.5],
    ["250,000.50", 250000.5],
    ["€ 250 000", 250000],
    ["1,5", 1.5],
    ["99.95", 99.95],
    ["", null],
    ["  ", null],
  ])("reads %j as %j", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("flags text that is not a number", () => {
    expect(parseAmount("1.2.3,4,5")).toBeNaN();
    expect(parseAmount("-500")).toBeNaN();
  });
});

describe("job form", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    Object.entries(fields).forEach(([k, v]) => f.set(k, v));
    return f;
  };

  it("accepts a minimal job and fills defaults", () => {
    const r = readJobForm(form({ title: "  Launch film ", job_number: " kskbpe26-501 " }));
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toMatchObject({
      title: "Launch film",
      job_number: "KSKBPE26-501",
      client: null,
      status: "briefing",
      bidding_mode: "triple",
      currency: "EUR",
      budget_target_net: null,
    });
  });

  it("reads the budget and currency", () => {
    const r = readJobForm(form({ title: "x", job_number: "KSKBPE26-501", budget_target_net: "111.900", currency: "eur" }));
    expect(r.success && r.data.budget_target_net).toBe(111900);
    expect(r.success && r.data.currency).toBe("EUR");
  });

  it("refuses a missing title, a bad budget and an unknown status", () => {
    const ok = { job_number: "KSKBPE26-501" };
    expect(readJobForm(form({ ...ok, title: "  " })).success).toBe(false);
    const bad = readJobForm(form({ ...ok, title: "x", budget_target_net: "lots" }));
    expect(bad.success).toBe(false);
    expect(readJobForm(form({ ...ok, title: "x", status: "cancelled" })).success).toBe(false);
  });

  it("requires Account's job number in its format", () => {
    expect(readJobForm(form({ title: "x" })).success).toBe(false);
    for (const good of ["KSKBPE26-501", "HMEAVA26-0305", "kskbpe26 - 501"]) {
      expect(readJobForm(form({ title: "x", job_number: good })).success, good).toBe(true);
    }
    for (const bad of ["501", "KSKBPE-501", "KSKBPE26501", "KSKBPE26-5", "K26-501"]) {
      expect(readJobForm(form({ title: "x", job_number: bad })).success, bad).toBe(false);
    }
  });
});

describe("files", () => {
  it("makes storage-safe names", () => {
    expect(safeFileName("Žilina Bid v2 (final).PDF")).toBe("Zilina-Bid-v2-final.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName(".env")).toBe("env");
    expect(safeFileName("???")).toBe("file");
  });

  it("puts files in their job folder", () => {
    expect(storagePath("job-1", "file-9", "Treatment A.pdf")).toBe("job-1/file-9-Treatment-A.pdf");
  });

  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(null)).toBe("");
  });
});

describe("display", () => {
  it("formats money", () => {
    expect(formatMoney(250000, "EUR")).toBe("€250,000");
    expect(formatMoney(null, "EUR")).toBe("Not set");
  });

  it("describes audit entries in plain words", () => {
    expect(describeAudit({ action: "insert", entity: "jobs", details: {} })).toBe("created the job");
    expect(
      describeAudit({ action: "update", entity: "jobs", details: { status: { from: "briefing", to: "bidding" } } }),
    ).toBe("changed status to Triple bid");
    expect(
      describeAudit(
        { action: "insert", entity: "job_members", details: { user_id: "u1", role: "account" } },
        { u1: "Anna" },
      ),
    ).toBe("added Anna as Account");
    expect(
      describeAudit({ action: "insert", entity: "job_files", details: { kind: "bid", name: "Bid A.pdf" } }),
    ).toBe('uploaded bid "Bid A.pdf"');
  });

  it("only follows same-site paths after login", () => {
    expect(safeNextPath("/jobs/1")).toBe("/jobs/1");
    expect(safeNextPath("//evil.com")).toBe("/jobs");
    expect(safeNextPath("https://evil.com")).toBe("/jobs");
    expect(safeNextPath(null)).toBe("/jobs");
  });
});

import { initials, matchesQuery, nextStep, normaliseJobNumber } from "./domain";

describe("search and guidance", () => {
  it("matches every word, any order, ignoring accents", () => {
    expect(matchesQuery("Žilina anniversary Kia", "kia zilina")).toBe(true);
    expect(matchesQuery("TUCSON launch film", "launch bayon")).toBe(false);
    expect(matchesQuery("anything", "  ")).toBe(true);
  });

  it("makes initials", () => {
    expect(initials({ full_name: "Pia Maria Producer", email: "p@x" })).toBe("PP");
    expect(initials({ full_name: null, email: "anna@innocean.eu" })).toBe("A");
  });

  it("suggests the next step in working order", () => {
    const base = { jobId: "j", canEdit: true };
    expect(nextStep({ ...base, teamSize: 1, kinds: [] })?.action).toBe("Add the team");
    expect(nextStep({ ...base, teamSize: 3, kinds: [] })?.action).toBe("Add the brief");
    expect(nextStep({ ...base, teamSize: 3, kinds: ["script"] })?.action).toBe("Write the production brief");
    expect(nextStep({ ...base, teamSize: 3, kinds: ["script", "production_brief"] })?.action).toBe("Add a bid");
    expect(nextStep({ ...base, teamSize: 3, kinds: ["script", "production_brief", "bid"] })).toBeNull();
    expect(nextStep({ ...base, teamSize: 3, kinds: [], briefs: ["creative_brief", "production_brief"], bids: 1 })).toBeNull();
    expect(nextStep({ ...base, canEdit: false, teamSize: 1, kinds: [] })).toBeNull();
  });
});

describe("job numbers with a leading zero", () => {
  it("keeps one form so -501 and -0501 are the same job", () => {
    expect(normaliseJobNumber("kskbpe26-0501")).toBe("KSKBPE26-501");
    expect(normaliseJobNumber("KSKBPE26-501")).toBe("KSKBPE26-501");
    expect(normaliseJobNumber("KSKBPE26-0050")).toBe("KSKBPE26-050");
    expect(normaliseJobNumber("KSKBPE26-12345")).toBe("KSKBPE26-12345");
  });
});
