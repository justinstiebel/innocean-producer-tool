import { z } from "zod";

// Vendors per job: every kind of content has its own kind of creative lead.
export const CONTENT_TYPES = ["film", "photo", "social", "digital", "audio", "other"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export const CONTENT_LABELS: Record<ContentType, string> = {
  film: "Film",
  photo: "Photography",
  social: "Social",
  digital: "Digital",
  audio: "Audio",
  other: "Other",
};
export const LEAD_ROLE: Record<ContentType, string> = {
  film: "Director",
  photo: "Photographer",
  social: "Creative director",
  digital: "Creative director",
  audio: "Composer",
  other: "Creative lead",
};

export const VENDOR_STATUSES = ["considering", "invited", "accepted", "not_this_time"] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];
export const VENDOR_STATUS_LABELS: Record<VendorStatus, string> = {
  considering: "Considering",
  invited: "Invited to pitch",
  accepted: "Accepted",
  not_this_time: "Not this time",
};

export const LEAD_STATUSES = ["proposed", "accepted", "declined"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = { proposed: "Put forward", accepted: "Accepted", declined: "Not this time" };

export const leadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(60),
  status: z.enum(LEAD_STATUSES).catch("proposed"),
});
export type VendorLead = z.infer<typeof leadSchema>;

export type JobVendorRow = {
  id: string;
  job_id: string;
  company: string;
  content_type: ContentType;
  status: VendorStatus;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  leads: VendorLead[];
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

// Leads by name: a later mention of the same person updates them, never doubles them.
export function mergeLeads(current: VendorLead[], incoming: VendorLead[]): VendorLead[] {
  const out = [...current];
  for (const l of incoming) {
    const i = out.findIndex((o) => o.name.trim().toLowerCase() === l.name.trim().toLowerCase());
    if (i >= 0) out[i] = { ...out[i], ...l };
    else out.push(l);
  }
  return out.slice(0, 20);
}
