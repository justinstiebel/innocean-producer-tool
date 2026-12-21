// Types for the database schema in supabase/migrations.
// Written by hand to match `supabase gen types typescript`; regenerate
// with the Supabase CLI once a project is linked.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type JobRole = "producer" | "account" | "creative" | "viewer";
export type JobStatus = "briefing" | "bidding" | "awarded" | "in_production" | "delivered" | "closed";
export type BiddingMode = "single" | "triple";
export type CostApproval = "not_requested" | "requested" | "approved";
export type FileKind =
  | "creative_brief"
  | "script"
  | "production_brief"
  | "treatment"
  | "bid"
  | "timing"
  | "contract"
  | "other";

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  is_admin: boolean;
  created_at: string;
};

export type JobRow = {
  id: string;
  job_number: string;
  title: string;
  client: string | null;
  brand: string | null;
  campaign: string | null;
  status: JobStatus;
  bidding_mode: BiddingMode;
  budget_target_net: number | null;
  currency: string;
  cost_approval: CostApproval;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type JobMemberRow = {
  job_id: string;
  user_id: string;
  role: JobRole;
  added_by: string | null;
  created_at: string;
};

export type JobFileRow = {
  id: string;
  job_id: string;
  kind: FileKind;
  name: string;
  storage_path: string;
  size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
};

export type AuditRow = {
  id: number;
  job_id: string | null;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Json;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, { id: string; email: string; full_name?: string | null }, { full_name?: string | null }>;
      jobs: Table<
        JobRow,
        Partial<Omit<JobRow, "title" | "job_number">> & { title: string; job_number: string }
      >;
      job_members: Table<JobMemberRow, { job_id: string; user_id: string; role: JobRole; added_by?: string | null }>;
      job_files: Table<
        JobFileRow,
        Partial<JobFileRow> & { job_id: string; kind: FileKind; name: string; storage_path: string }
      >;
      audit_log: Table<AuditRow, never, never>;
    };
    Views: { [_ in never]: never };
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      can_edit_job: { Args: { p_job_id: string }; Returns: boolean };
      job_role_of: { Args: { p_job_id: string }; Returns: JobRole | null };
      can_upload_kind: { Args: { p_job_id: string; p_kind: FileKind }; Returns: boolean };
      job_has_members: { Args: { p_job_id: string }; Returns: boolean };
    };
    Enums: {
      job_role: JobRole;
      job_status: JobStatus;
      bidding_mode: BiddingMode;
      cost_approval: CostApproval;
      file_kind: FileKind;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
