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

// The job flow, in order: Brief, Triple bid, Approve, Working, Wrap, Complete.
export const STATUS_LABELS: Record<JobStatus, string> = {
  briefing: "Brief",
  bidding: "Triple bid",
  awarded: "Approve",
  in_production: "Working",
  delivered: "Wrap",
  closed: "Complete",
};

// What each stage is for, and what moves a job on to the next.
export const FLOW_HINTS: Record<JobStatus, { doing: string; done: string }> = {
  briefing: { doing: "Collect the creative and production briefs and get the team on the job.", done: "Both briefs are in" },
  bidding: { doing: "Bids and treatments come in; compare them line by line.", done: "Bids compared" },
  awarded: { doing: "Recommend a bid and get the client's approval on cost and idea.", done: "A bid is approved" },
  in_production: { doing: "Pre-production, shoot and post. Watch timings, approvals and add-ons.", done: "Delivered" },
  delivered: { doing: "Deliverables against the brief, final cost, buyouts confirmed and dated.", done: "Final cost signed off" },
  closed: { doing: "Done. Buyout end dates stay watched.", done: "Closed" },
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
  client_brief: "Client brief",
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

// isAdmin here means "sees every job": an admin or the Head of Production.
export type Viewer = { role: JobRole | null; isAdmin: boolean };

export type AccessLevel = "regular" | "head" | "admin" | "head_admin";
export const ACCESS_LEVELS: AccessLevel[] = ["regular", "head", "admin", "head_admin"];
export const ACCESS_LABELS: Record<AccessLevel, string> = { regular: "Regular", head: "Head of Production", admin: "Admin", head_admin: "Head of Production + Admin" };

export function accessOf(p: { is_admin: boolean; is_head?: boolean | null }): AccessLevel {
  return p.is_admin ? (p.is_head ? "head_admin" : "admin") : p.is_head ? "head" : "regular";
}

export function seesAllJobs(p: { is_admin: boolean; is_head?: boolean | null }): boolean {
  return p.is_admin || Boolean(p.is_head);
}

export function canEditJob(v: Viewer): boolean {
  return v.isAdmin || v.role === "producer";
}

export function canDeleteJob(v: Viewer): boolean {
  return v.isAdmin;
}

// Money (bids, costs) is for producers, account and Head of Production.
export function canSeeCosts(v: Viewer): boolean {
  return v.isAdmin || v.role === "producer" || v.role === "account";
}

export function canAddBrief(v: Viewer, kind: "client_brief" | "creative_brief" | "production_brief"): boolean {
  if (canEditJob(v)) return true;
  return (v.role === "account" && kind === "client_brief") || (v.role === "creative" && kind === "creative_brief");
}

export function uploadableKinds(v: Viewer): FileKind[] {
  if (canEditJob(v)) return FILE_KINDS;
  if (v.role === "creative") return ["creative_brief", "script"];
  if (v.role === "account") return ["client_brief"];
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
  // Account writes the same number with and without a leading zero
  // (-501 and -0501): keep one form, at least three digits, so it stays one job.
  return input
    .replace(/\s+/g, "")
    .toUpperCase()
    .replace(/-(\d+)$/, (_, n: string) => `-${n.replace(/^0+(?=\d{3})/, "")}`);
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
  client_price_net: z
    .string()
    .optional()
    .transform((s, ctx) => {
      const n = parseAmount(s ?? "");
      if (Number.isNaN(n)) {
        ctx.addIssue({ code: "custom", message: "Enter the client price as a number, like 280000." });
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
    client_price_net: get("client_price_net"),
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

// The only file types the app accepts, by extension, with the content
// type they are stored as. Keep in step with the bucket's
// allowed_mime_types (supabase/migrations/*_security_hardening.sql).
// HTML, SVG and scripts are never accepted.
export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  zip: "application/zip",
};

export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES).map((e) => `.${e}`).join(",");

export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

// Checks the first bytes of a file against what its extension claims,
// so a renamed HTML page or program is not accepted as a PDF.
export function contentMatchesExtension(ext: string, head: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((b, i) => head[i] === b);
  const ascii = (from: number, text: string) =>
    [...text].every((c, i) => head[from + i] === c.charCodeAt(0));
  const ole = () => starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  const zip = () => starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06);
  const isoMedia = () => ascii(4, "ftyp");

  switch (ext) {
    case "pdf": return ascii(0, "%PDF-");
    case "doc": case "xls": case "ppt": return ole();
    case "docx": case "xlsx": case "pptx": case "zip": return zip();
    case "png": return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "jpg": case "jpeg": return starts(0xff, 0xd8, 0xff);
    case "webp": return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "wav": return ascii(0, "RIFF") && ascii(8, "WAVE");
    case "heic": case "mp4": case "m4v": case "mov": case "m4a":
      return isoMedia() || (ext === "mov" && (ascii(4, "moov") || ascii(4, "wide") || ascii(4, "mdat")));
    case "mp3": return ascii(0, "ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    case "txt": case "csv": {
      // Plain text: no NUL bytes and nothing that looks like markup.
      if (head.includes(0)) return false;
      const text = new TextDecoder().decode(head).trimStart().toLowerCase();
      return !/^<(!doctype|html|svg|script|\?xml)/.test(text);
    }
    default: return false;
  }
}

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
  client_price_net: "client price",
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

  if (entry.entity === "job_invites") {
    const role = ROLE_LABELS[str(d.role) as JobRole] ?? "team member";
    if (entry.action === "insert") return `invited someone as ${role} (before their first sign-in)`;
    if (entry.action === "delete") return "removed an invite";
    return "changed an invite";
  }

  if (entry.entity === "job_files") {
    const kind = FILE_KIND_LABELS[str(d.kind) as FileKind] ?? "file";
    if (entry.action === "insert") return `uploaded ${kind.toLowerCase()} "${str(d.name)}"`;
    if (entry.action === "delete") return `deleted ${kind.toLowerCase()} "${str(d.name)}"`;
  }

  if (entry.entity === "briefs") {
    const briefNames: Record<string, string> = { client_brief: "client brief", creative_brief: "creative brief", production_brief: "production brief" };
    const kind = briefNames[str(d.kind)] ?? "brief";
    if (entry.action === "insert") return `saved ${kind} version ${String(d.version ?? "")}`.trim();
    if (entry.action === "delete") return `deleted ${kind} version ${String(d.version ?? "")}`.trim();
  }

  if (entry.entity === "bids") {
    if (entry.action === "insert") return `added a bid from ${str(d.vendor)}`;
    if (entry.action === "delete") return `deleted the bid from ${str(d.vendor)}`;
    const status = (d.status as { to?: string } | undefined)?.to;
    if (status === "awarded") return "awarded a bid";
    if (status) return `marked a bid ${status}`;
    return "updated a bid";
  }

  if (entry.entity === "timings") {
    const title = str(d.title) || str((d.title as { to?: string } | undefined)?.to);
    if (entry.action === "insert") return `added "${str(d.title)}" to the timings`;
    if (entry.action === "delete") return `removed "${str(d.title)}" from the timings`;
    if (d.starts_at || d.ends_at) return title ? `moved "${title}"` : "moved a date";
    return title ? `updated "${title}"` : "updated a date";
  }

  if (entry.entity === "buyouts") {
    const name = str(d.name) || str((d.name as { to?: string } | undefined)?.to);
    if (entry.action === "insert") return `added the buyout for ${str(d.name)}`;
    if (entry.action === "delete") return `removed the buyout for ${str(d.name)}`;
    if (d.ends_on || d.starts_on) return name ? `changed the period of the ${name} buyout` : "changed a buyout period";
    return name ? `updated the ${name} buyout` : "updated a buyout";
  }

  if (entry.entity === "treatments") {
    if (entry.action === "insert") return `added a treatment from ${str(d.vendor)}`;
    if (entry.action === "delete") return `removed the treatment from ${str(d.vendor)}`;
    const source = (d.summary_source as { to?: string } | undefined)?.to;
    if (d.summary && source === "ai") return "had AI summarise a treatment";
    if (d.summary) return "edited a treatment summary";
    return "updated a treatment";
  }

  if (entry.entity === "agency_costs") {
    if (entry.action === "insert") return `added agency cost "${str(d.label)}"`;
    if (entry.action === "delete") return `removed agency cost "${str(d.label)}"`;
  }

  return `${entry.action} ${entry.entity}`;
}

// Only same-site paths are allowed after login. Browsers drop tabs and
// newlines from URLs, so "/\t/evil.com" would become "//evil.com".
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next.length > 512) return "/jobs";
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return "/jobs";
  if (!next.startsWith("/") || next.startsWith("//")) return "/jobs";
  try {
    const url = new URL(next, "https://app.invalid");
    if (url.origin !== "https://app.invalid") return "/jobs";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/jobs";
  }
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
  { key: "briefing", title: "Briefing", hint: "Creative brief, scripts, production brief", kinds: ["creative_brief", "client_brief", "script", "production_brief"] },
  { key: "bidding", title: "Bids and treatments", hint: "What vendors send back", kinds: ["bid", "treatment"] },
  { key: "production", title: "Production", hint: "Timings, contracts and everything else", kinds: ["timing", "contract", "other"] },
];

export type NextStep = { text: string; action: string; href: string } | null;

// The one thing to do next on a job, in the order producers work.
// Briefs count whether they were written here or uploaded as files.
export function nextStep(input: {
  jobId: string;
  canEdit: boolean;
  teamSize: number;
  kinds: FileKind[];
  briefs?: ("client_brief" | "creative_brief" | "production_brief")[];
  bids?: number;
}): NextStep {
  if (!input.canEdit) return null;
  const has = (k: FileKind[]) => k.some((x) => input.kinds.includes(x));
  const brief = (k: "creative_brief" | "production_brief") => (input.briefs ?? []).includes(k);
  const base = `/jobs/${input.jobId}`;
  if (input.teamSize < 2)
    return { text: "Bring in account and creatives so everyone works from the same job.", action: "Add the team", href: `${base}/team` };
  if (!has(["creative_brief", "script"]) && !brief("creative_brief"))
    return { text: "Start with the agency's creative brief or script.", action: "Add the brief", href: `${base}/briefs` };
  if (!has(["production_brief"]) && !brief("production_brief"))
    return { text: "Write the production brief vendors will bid on.", action: "Write the production brief", href: `${base}/briefs#production_brief` };
  if (!has(["bid"]) && !input.bids)
    return { text: "Collect the vendors' bids here as they arrive.", action: "Add a bid", href: `${base}/bids` };
  return null;
}
