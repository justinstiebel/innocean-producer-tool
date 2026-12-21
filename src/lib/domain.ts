import { z } from "zod";
import type {
  AuditRow,
  BiddingMode,
  CostApproval,
  FileKind,
  JobRole,
  JobStatus,
} from "@/lib/database.types";

// ---------------------------------------------------------------------------
// Labels shown in the app
// ---------------------------------------------------------------------------

export const ROLE_LABELS: Record<JobRole, string> = {
  producer: "Producer",
  account: "Account",
  creative: "Creative",
  viewer: "Viewer",
};

export const ROLE_HINTS: Record<JobRole, string> = {
  producer: "Runs the job: edits everything, manages the team",
  account: "Reads the job and its files",
  creative: "Uploads scripts and the creative brief",
  viewer: "Reads only",
};

export const STATUS_LABELS: Record<JobStatus, string> = {
  briefing: "Briefing",
  bidding: "Bidding",
  awarded: "Awarded",
  in_production: "In production",
  delivered: "Delivered",
  closed: "Closed",
};

export const BIDDING_LABELS: Record<BiddingMode, string> = {
  single: "Single bid",
  triple: "Triple bid",
};

export const COST_APPROVAL_LABELS: Record<CostApproval, string> = {
  not_requested: "Not requested",
  requested: "Requested",
  approved: "Approved",
};

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  creative_brief: "Creative brief",
  script: "Script",
  production_brief: "Production brief",
  treatment: "Treatment",
  bid: "Bid",
  timing: "Timing",
  contract: "Contract",
  other: "Other",
};

export const ROLES = Object.keys(ROLE_LABELS) as JobRole[];
export const STATUSES = Object.keys(STATUS_LABELS) as JobStatus[];
export const BIDDING_MODES = Object.keys(BIDDING_LABELS) as BiddingMode[];
export const COST_APPROVALS = Object.keys(COST_APPROVAL_LABELS) as CostApproval[];
export const FILE_KINDS = Object.keys(FILE_KIND_LABELS) as FileKind[];

// ---------------------------------------------------------------------------
// Permissions: mirrors the database rules so the screens only offer what
// will be allowed. The database stays the authority.
// ---------------------------------------------------------------------------

export type Viewer = { role: JobRole | null; isAdmin: boolean };

export function canEditJob(v: Viewer): boolean {
  return v.isAdmin || v.role === "producer";
}

export function canDeleteJob(v: Viewer): boolean {
  return v.isAdmin;
}

export function uploadableKinds(v: Viewer): FileKind[] {
  if (canEditJob(v)) return FILE_KINDS;
  if (v.role === "creative") return ["creative_brief", "script"];
  return [];
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional()
    .transform((s) => s ?? null);

// Accepts "250000", "250.000", "250,000.50", "250.000,50", "€ 250 000".
export function parseAmount(input: string): number | null {
  const raw = input.replace(/\b(EUR|USD|GBP|CHF)\b/gi, "").replace(/[\s€$£]/g, "");
  if (raw === "") return null;
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  let normalised: string;
  if (lastComma > -1 && lastDot > -1) {
    // Whichever comes last is the decimal separator.
    normalised =
      lastComma > lastDot
        ? raw.replace(/\./g, "").replace(",", ".")
        : raw.replace(/,/g, "");
  } else if (lastComma > -1) {
    // "250,50" is a decimal; "250,000" is thousands.
    normalised = /,\d{3}$/.test(raw) && raw.split(",").length >= 2 ? raw.replace(/,/g, "") : raw.replace(",", ".");
  } else if (lastDot > -1) {
    normalised = /\.\d{3}$/.test(raw) && raw.split(".").length >= 2 ? raw.replace(/\./g, "") : raw;
  } else {
    normalised = raw;
  }
  if (!/^\d+(\.\d+)?$/.test(normalised)) return NaN;
  return Math.round(Number(normalised) * 100) / 100;
}

// Job numbers come from Account and are the job's key everywhere,
// e.g. KSKBPE26-501 or HMEAVA26-0305: letters, two-digit year, dash, number.
export const JOB_NUMBER_PATTERN = /^[A-Z]{2,10}\d{2}-\d{3,5}$/;

export function normaliseJobNumber(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export const jobSchema = z.object({
  title: z.string().trim().min(1, "Give the job a title.").max(200),
  job_number: z
    .string({ error: "Enter the job number from Account." })
    .transform(normaliseJobNumber)
    .pipe(
      z
        .string()
        .min(1, "Enter the job number from Account.")
        .regex(JOB_NUMBER_PATTERN, "Use the job number as Account issues it, like KSKBPE26-501."),
    ),
  client: optionalText(120),
  brand: optionalText(120),
  campaign: optionalText(120),
  status: z.enum(STATUSES as [JobStatus, ...JobStatus[]]).default("briefing"),
  bidding_mode: z.enum(BIDDING_MODES as [BiddingMode, ...BiddingMode[]]).default("triple"),
  cost_approval: z
    .enum(COST_APPROVALS as [CostApproval, ...CostApproval[]])
    .default("not_requested"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Use a three-letter currency code, like EUR.")
    .default("EUR"),
  budget_target_net: z
    .string()
    .optional()
    .transform((s, ctx) => {
      const n = parseAmount(s ?? "");
      if (Number.isNaN(n)) {
        ctx.addIssue({ code: "custom", message: "Enter the budget as a number, like 250000." });
        return z.NEVER;
      }
      return n;
    }),
  notes: optionalText(4000),
});

export type JobInput = z.output<typeof jobSchema>;

export function readJobForm(form: FormData) {
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return jobSchema.safeParse({
    title: get("title") ?? "",
    job_number: get("job_number") ?? "",
    client: get("client"),
    brand: get("brand"),
    campaign: get("campaign"),
    status: get("status") || undefined,
    bidding_mode: get("bidding_mode") || undefined,
    cost_approval: get("cost_approval") || undefined,
    currency: get("currency") || undefined,
    budget_target_net: get("budget_target_net"),
    notes: get("notes"),
  });
}

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.");

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

// Storage keys stay plain ASCII; the original name is kept in the database.
export function safeFileName(fullName: string): string {
  const name = fullName.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  const clean = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9-_]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  const b = clean(base).slice(0, 80) || "file";
  const e = clean(ext).slice(0, 10).toLowerCase();
  return e ? `${b}.${e}` : b;
}

export function storagePath(jobId: string, fileId: string, name: string): string {
  return `${jobId}/${fileId}-${safeFileName(name)}`;
}

export const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function formatBytes(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

export function formatMoney(amount: number | null, currency: string): string {
  if (amount == null) return "Not set";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
  }).format(new Date(iso));
}

export function personName(p: { full_name: string | null; email: string } | null | undefined): string {
  if (!p) return "Someone";
  return p.full_name?.trim() || p.email;
}

const FIELD_LABELS: Record<string, string> = {
  title: "title",
  job_number: "job number",
  client: "client",
  brand: "brand",
  campaign: "campaign",
  status: "status",
  bidding_mode: "bidding mode",
  budget_target_net: "budget target",
  currency: "currency",
  cost_approval: "cost approval",
  notes: "notes",
  role: "role",
};

// One plain sentence per audit entry, e.g. "changed status to Bidding".
export function describeAudit(entry: Pick<AuditRow, "action" | "entity" | "details">, names: Record<string, string> = {}): string {
  const d = (entry.details ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");

  if (entry.entity === "jobs") {
    if (entry.action === "insert") return "created the job";
    if (entry.action === "delete") return "deleted the job";
    const changes = Object.entries(d).map(([field, change]) => {
      const to = (change as { to?: unknown })?.to;
      const label = FIELD_LABELS[field] ?? field.replace(/_/g, " ");
      if (field === "status" && typeof to === "string") return `changed status to ${STATUS_LABELS[to as JobStatus] ?? to}`;
      if (field === "cost_approval" && typeof to === "string")
        return `set cost approval to ${COST_APPROVAL_LABELS[to as CostApproval] ?? to}`;
      if (field === "bidding_mode" && typeof to === "string")
        return `switched to ${BIDDING_LABELS[to as BiddingMode] ?? to}`;
      return `updated ${label}`;
    });
    return changes.join(", ") || "updated the job";
  }

  if (entry.entity === "job_members") {
    const who = names[str(d.user_id)] ?? "a team member";
    const role = ROLE_LABELS[str(d.role) as JobRole] ?? str(d.role);
    if (entry.action === "insert") return `added ${who} as ${role}`;
    if (entry.action === "delete") return `removed ${who}`;
    const to = (d.role as { to?: string } | undefined)?.to;
    return `changed a team member's role to ${ROLE_LABELS[to as JobRole] ?? to ?? "a new role"}`;
  }

  if (entry.entity === "job_files") {
    const kind = FILE_KIND_LABELS[str(d.kind) as FileKind] ?? "file";
    if (entry.action === "insert") return `uploaded ${kind.toLowerCase()} "${str(d.name)}"`;
    if (entry.action === "delete") return `deleted ${kind.toLowerCase()} "${str(d.name)}"`;
  }

  return `${entry.action} ${entry.entity}`;
}

// Only same-site paths are allowed after login.
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/jobs";
  return next;
}

// ---------------------------------------------------------------------------
// Search and guidance
// ---------------------------------------------------------------------------

const fold = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Every word typed must appear somewhere, in any order, ignoring accents.
export function matchesQuery(haystack: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fold(haystack);
  return words.every((w) => text.includes(w));
}

export function initials(p: { full_name: string | null; email: string } | null | undefined): string {
  if (!p) return "?";
  const name = p.full_name?.trim();
  if (name) {
    const parts = name.split(/\s+/);
    return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  return p.email[0]?.toUpperCase() ?? "?";
}

// File kinds grouped by the stage of the job they belong to.
export const FILE_STAGES: { key: string; title: string; hint: string; kinds: FileKind[] }[] = [
  { key: "briefing", title: "Briefing", hint: "Creative brief, scripts, production brief", kinds: ["creative_brief", "script", "production_brief"] },
  { key: "bidding", title: "Bids and treatments", hint: "What vendors send back", kinds: ["bid", "treatment"] },
  { key: "production", title: "Production", hint: "Timings, contracts and everything else", kinds: ["timing", "contract", "other"] },
];

export type NextStep = { text: string; action: string; href: string } | null;

// The one thing to do next on a job, in the order producers work.
export function nextStep(input: {
  jobId: string;
  canEdit: boolean;
  teamSize: number;
  kinds: FileKind[];
}): NextStep {
  if (!input.canEdit) return null;
  const has = (k: FileKind[]) => k.some((x) => input.kinds.includes(x));
  const base = `/jobs/${input.jobId}`;
  if (input.teamSize < 2)
    return { text: "Bring in account and creatives so everyone works from the same job.", action: "Add the team", href: `${base}#team` };
  if (!has(["creative_brief", "script"]))
    return { text: "Start with the agency's creative brief or script.", action: "Upload the brief", href: `${base}#files` };
  if (!has(["production_brief"]))
    return { text: "Write the production brief vendors will bid on.", action: "Upload the production brief", href: `${base}#files` };
  if (!has(["bid"]))
    return { text: "Collect the vendors' bids here as they arrive.", action: "Upload a bid", href: `${base}#files` };
  return null;
}
