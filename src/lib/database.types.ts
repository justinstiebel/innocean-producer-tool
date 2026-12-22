import type { JobVendorRow } from "./vendors";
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
  | "client_brief"
  | "script"
  | "production_brief"
  | "treatment"
  | "bid"
  | "timing"
  | "contract"
  | "other";

export type BriefKind = "client_brief" | "creative_brief" | "production_brief";
export type BidStatus = "invited" | "received" | "shortlisted" | "awarded" | "declined";
export type CostCategory =
  | "pre_production"
  | "crew"
  | "talent"
  | "equipment"
  | "studio_location"
  | "studio"
  | "stock"
  | "animation"
  | "art_wardrobe"
  | "travel"
  | "post_production"
  | "music_sound"
  | "insurance"
  | "production_fee"
  | "contingency"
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
  is_head: boolean;
  ai_level: "all" | "important" | "quiet";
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
  client_price_net: number | null;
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

export type BriefRow = {
  id: string;
  job_id: string;
  kind: BriefKind;
  version: number;
  body: string;
  change_note: string | null;
  file_id: string | null;
  body_source: SummarySource | null;
  created_by: string | null;
  created_at: string;
};

export type BidRow = {
  id: string;
  job_id: string;
  vendor: string;
  director: string | null;
  executive_producer: string | null;
  nda_signed_on: string | null;
  nda_sent_on: string | null;
  nda_address: string | null;
  nda_place: string | null;
  nda_signatory: string | null;
  nda_signatory_title: string | null;
  shoot_city: string | null;
  shoot_country: string | null;
  shoot_days: number | null;
  shoot_dates: string | null;
  shoot_format: string | null;
  dop: string | null;
  second_year_net: number | null;
  offer_valid_until: string | null;
  discount_net: number | null;
  weather_day_net: number | null;
  payment_terms: string | null;
  exclusions: string | null;
  status: BidStatus;
  currency: string;
  received_on: string | null;
  notes: string | null;
  file_id: string | null;
  kind: BidKind;
  follows_bid_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BidKind = "main" | "follow_up";

export type BidLineRow = {
  bid_id: string;
  job_id: string;
  category: CostCategory;
  amount_net: number;
  note: string | null;
  unit: BidLineUnit;
  quantity: number | null;
  line_status: BidLineStatus;
  detail: BidSubLine[] | null;
};

// One detail line inside a cost section (SCoPE style): what, how many, rate.
// sub is the lettered row on the triple bid sheet (a, b, c); code is the
// line's number in the vendor's own budget (3.401), when it was read from it.
export type BidSubLine = { label: string; qty: number; rate: number; sub?: string; code?: string };

export type BidLineStatus = "quoted" | "excluded" | "separate";

export type BidLineUnit = "flat" | "day" | "week" | "hour" | "item";

export type TimingKind = "meeting" | "deadline" | "shoot" | "delivery" | "review" | "other";

export type TimingRow = {
  id: string;
  job_id: string;
  kind: TimingKind;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  notes: string | null;
  attendees: string[];
  source: string | null;
  external_uid: string | null;
  sequence: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type JobAiStatusRow = {
  job_id: string;
  summary: string;
  generated_at: string;
  generated_by: string | null;
};

export type JobStateRow = {
  job_id: string;
  health: "on_track" | "attention" | "stuck";
  summary: string;
  items: unknown;
  generated_at: string;
  generated_by: string | null;
};

export type AiDismissalRow = { user_id: string; job_id: string; fingerprint: string; created_at: string };

export type AiCallRow = {
  id: number;
  user_id: string | null;
  job_id: string | null;
  task: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cost_usd: number;
  created_at: string;
};

export type PersonRow = {
  id: string;
  email: string;
  full_name: string | null;
  title: string | null;
  company: string | null;
  phone: string | null;
  user_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type JobInviteRow = {
  job_id: string;
  person_id: string;
  role: JobRole;
  invited_by: string | null;
  created_at: string;
};

export type BuyoutKind = "actor" | "voice" | "music" | "stock" | "location" | "other";

export type BuyoutRow = {
  id: string;
  job_id: string;
  kind: BuyoutKind;
  name: string;
  holder: string | null;
  media: string[];
  territories: string | null;
  starts_on: string;
  ends_on: string | null;
  fee: number | null;
  currency: string;
  extension_terms: string | null;
  notes: string | null;
  file_id: string | null;
  bid_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BuyoutProposalRow = {
  id: string;
  job_id: string;
  bid_id: string;
  line: string;
  verdict: "buyout" | "unsure";
  reason: string | null;
  kind: BuyoutKind;
  name: string;
  holder: string | null;
  media: string[];
  territories: string | null;
  term_months: number | null;
  starts_on: string | null;
  ends_on: string | null;
  fee: number | null;
  renewal_terms: string | null;
  replaces_buyout_id: string | null;
  source: "ai" | "producer";
  status: "proposed" | "accepted" | "rejected";
  buyout_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_by: string | null;
  created_at: string;
};

type BuyoutWrite = {
  kind?: BuyoutKind;
  name?: string;
  holder?: string | null;
  media?: string[];
  territories?: string | null;
  starts_on?: string;
  ends_on?: string | null;
  fee?: number | null;
  currency?: string;
  extension_terms?: string | null;
  notes?: string | null;
  file_id?: string | null;
  bid_id?: string | null;
};

export type SummarySource = "ai" | "manual";

export type TreatmentRow = {
  id: string;
  job_id: string;
  file_id: string;
  vendor: string;
  bid_id: string | null;
  summary: Json | null;
  summary_source: SummarySource | null;
  summarized_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type AgencyCostRow = {
  id: string;
  job_id: string;
  label: string;
  amount_net: number;
  kind: "markup" | "fee" | "cost";
  quantity: number;
  unit: "flat" | "day" | "hour" | "item" | "percent";
  rate: number | null;
  position: number;
  // Set when the line belongs to one vendor's bid (their buyouts, music usage); empty = every bid.
  bid_id: string | null;
  created_by: string | null;
  created_at: string;
};

export type FreelancerRow = {
  id: string;
  name: string;
  email: string | null;
  buy_rate: number;
  sell_rate: number;
  currency: string;
  notes: string | null;
  active: boolean;
  created_by: string | null;
  created_at: string;
};

export type FreelancerBookingRow = {
  id: string;
  freelancer_id: string;
  job_id: string;
  starts_on: string | null;
  ends_on: string | null;
  days_sold: number;
  days_worked: number | null;
  buy_rate: number;
  sell_rate: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, { id: string; email: string; full_name?: string | null }, { full_name?: string | null; ai_level?: ProfileRow["ai_level"] }>;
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
      briefs: Table<
        BriefRow,
        { job_id: string; kind: BriefKind; body: string; change_note?: string | null; file_id?: string | null; body_source?: SummarySource | null },
        never
      >;
      bids: Table<
        BidRow,
        Partial<Omit<BidRow, "job_id" | "vendor">> & { job_id: string; vendor: string },
        Partial<Pick<BidRow, "vendor" | "director" | "executive_producer" | "status" | "currency" | "received_on" | "notes" | "file_id" | "kind" | "follows_bid_id" | "nda_signed_on" | "shoot_city" | "shoot_country" | "shoot_days" | "shoot_dates" | "shoot_format" | "dop" | "second_year_net" | "offer_valid_until" | "discount_net" | "weather_day_net" | "payment_terms" | "exclusions" | "nda_sent_on" | "nda_address" | "nda_place" | "nda_signatory" | "nda_signatory_title">>
      >;
      bid_lines: Table<
        BidLineRow,
        { bid_id: string; job_id: string; category: CostCategory; amount_net: number; note?: string | null; unit?: BidLineUnit; quantity?: number | null; line_status?: BidLineStatus; detail?: BidSubLine[] | null },
        { amount_net?: number; note?: string | null; unit?: BidLineUnit; quantity?: number | null; line_status?: BidLineStatus; detail?: BidSubLine[] | null }
      >;
      agency_costs: Table<
        AgencyCostRow,
        { job_id: string; label: string; amount_net: number } & Partial<Pick<AgencyCostRow, "kind" | "quantity" | "unit" | "rate" | "position" | "bid_id">>,
        Partial<Pick<AgencyCostRow, "label" | "amount_net" | "kind" | "quantity" | "unit" | "rate" | "position" | "bid_id">>
      >;
      freelancers: Table<
        FreelancerRow,
        Pick<FreelancerRow, "name" | "buy_rate" | "sell_rate"> & Partial<Pick<FreelancerRow, "email" | "currency" | "notes" | "active">>,
        Partial<Pick<FreelancerRow, "name" | "email" | "buy_rate" | "sell_rate" | "currency" | "notes" | "active">>
      >;
      freelancer_bookings: Table<
        FreelancerBookingRow,
        Pick<FreelancerBookingRow, "freelancer_id" | "job_id" | "days_sold" | "buy_rate" | "sell_rate"> & Partial<Pick<FreelancerBookingRow, "starts_on" | "ends_on" | "days_worked" | "notes">>,
        Partial<Pick<FreelancerBookingRow, "starts_on" | "ends_on" | "days_sold" | "days_worked" | "buy_rate" | "sell_rate" | "notes">>
      >;
      job_vendors: Table<
        JobVendorRow,
        Pick<JobVendorRow, "job_id" | "company"> & Partial<Pick<JobVendorRow, "content_type" | "status" | "contact_name" | "contact_email" | "contact_phone" | "leads" | "notes">>,
        Partial<Pick<JobVendorRow, "company" | "content_type" | "status" | "contact_name" | "contact_email" | "contact_phone" | "leads" | "notes">>
      >;
      timings: Table<
        TimingRow,
        {
          job_id: string;
          kind: TimingKind;
          title: string;
          starts_at: string;
          ends_at?: string | null;
          all_day?: boolean;
          location?: string | null;
          notes?: string | null;
          attendees?: string[];
          source?: string | null;
          external_uid?: string | null;
        },
        {
          kind?: TimingKind;
          title?: string;
          starts_at?: string;
          ends_at?: string | null;
          all_day?: boolean;
          location?: string | null;
          notes?: string | null;
          attendees?: string[];
          source?: string | null;
        }
      >;
      job_state: Table<
        JobStateRow,
        { job_id: string; health: JobStateRow["health"]; summary: string; items: unknown; generated_at?: string; generated_by: string },
        { health?: JobStateRow["health"]; summary?: string; items?: unknown; generated_at?: string; generated_by?: string }
      >;
      ai_dismissals: Table<AiDismissalRow, { job_id: string; fingerprint: string; user_id?: string }, never>;
      ai_calls: Table<
        AiCallRow,
        { user_id: string; job_id: string | null; task: string; model: string; input_tokens: number; output_tokens: number; cache_read_tokens: number; cost_usd: number },
        never
      >;
      job_ai_status: Table<
        JobAiStatusRow,
        { job_id: string; summary: string; generated_at?: string; generated_by?: string },
        { summary?: string; generated_at?: string; generated_by?: string }
      >;
      people: Table<
        PersonRow,
        { email: string; full_name?: string | null; title?: string | null; company?: string | null; phone?: string | null },
        { full_name?: string | null; title?: string | null; company?: string | null; phone?: string | null }
      >;
      job_invites: Table<JobInviteRow, { job_id: string; person_id: string; role: JobRole }, { role?: JobRole }>;
      buyouts: Table<BuyoutRow, BuyoutWrite & { job_id: string; name: string; starts_on: string; bid_id: string }, BuyoutWrite>;
      buyout_proposals: Table<
        BuyoutProposalRow,
        Omit<BuyoutProposalRow, "id" | "job_id" | "status" | "buyout_id" | "decided_by" | "decided_at" | "created_by" | "created_at">,
        { status?: BuyoutProposalRow["status"]; buyout_id?: string | null }
      >;
      treatments: Table<
        TreatmentRow,
        { job_id: string; file_id: string; vendor: string; bid_id?: string | null },
        { vendor?: string; bid_id?: string | null; summary?: Json | null; summary_source?: SummarySource | null }
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      can_edit_job: { Args: { p_job_id: string }; Returns: boolean };
      job_role_of: { Args: { p_job_id: string }; Returns: JobRole | null };
      can_upload_kind: { Args: { p_job_id: string; p_kind: FileKind }; Returns: boolean };
      job_has_members: { Args: { p_job_id: string }; Returns: boolean };
      can_see_costs: { Args: { p_job_id: string }; Returns: boolean };
      can_read_job: { Args: { p_job_id: string }; Returns: boolean };
      can_manage_people: { Args: Record<string, never>; Returns: boolean };
      admin_set_admin: { Args: { p_user: string; p_admin: boolean }; Returns: undefined };
      admin_set_access: { Args: { p_user: string; p_access: "regular" | "head" | "admin" }; Returns: undefined };
      sees_all_jobs: { Args: Record<string, never>; Returns: boolean };
      admin_sign_in_list: { Args: Record<string, never>; Returns: { kind: "domain" | "email"; value: string; note: string | null }[] };
      admin_allow: { Args: { p_value: string; p_note?: string | null }; Returns: undefined };
      admin_disallow: { Args: { p_value: string }; Returns: undefined };
    };
    Enums: {
      job_role: JobRole;
      job_status: JobStatus;
      bidding_mode: BiddingMode;
      cost_approval: CostApproval;
      file_kind: FileKind;
      brief_kind: BriefKind;
      bid_status: BidStatus;
      cost_category: CostCategory;
      summary_source: SummarySource;
      timing_kind: TimingKind;
      buyout_kind: BuyoutKind;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
