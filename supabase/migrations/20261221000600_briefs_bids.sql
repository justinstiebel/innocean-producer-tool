-- Phase 2: briefs with versions, bids with cost lines, agency own costs.
--
-- Who sees money: producers, account people and Head of Production.
-- Creatives and viewers see the briefs but not bids or costs.

create type public.brief_kind as enum ('client_brief', 'creative_brief', 'production_brief');

create type public.bid_status as enum ('invited', 'received', 'shortlisted', 'awarded', 'declined');

create type public.cost_category as enum (
  'pre_production',
  'crew',
  'talent',
  'equipment',
  'studio_location',
  'art_wardrobe',
  'travel',
  'post_production',
  'music_sound',
  'insurance',
  'production_fee',
  'contingency',
  'other'
);

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

create or replace function public.can_see_costs(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or public.job_role_of(p_job_id) in ('producer', 'account');
$$;

-- Producers add every brief; account brings the client brief, creatives their own.
create or replace function public.can_add_brief(p_job_id uuid, p_kind public.brief_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_edit_job(p_job_id)
      or (public.job_role_of(p_job_id) = 'account' and p_kind = 'client_brief')
      or (public.job_role_of(p_job_id) = 'creative' and p_kind = 'creative_brief');
$$;

revoke execute on function public.can_see_costs(uuid) from public, anon;
revoke execute on function public.can_add_brief(uuid, public.brief_kind) from public, anon;
grant execute on function public.can_see_costs(uuid) to authenticated;
grant execute on function public.can_add_brief(uuid, public.brief_kind) to authenticated;

-- ---------------------------------------------------------------------------
-- Briefs: every save is a new version; old versions are never changed.
-- ---------------------------------------------------------------------------

create table public.briefs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind public.brief_kind not null,
  version integer not null,
  body text not null check (length(body) between 1 and 20000),
  change_note text check (change_note is null or length(change_note) <= 500),
  file_id uuid references public.job_files (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (job_id, kind, version)
);

create index briefs_job_idx on public.briefs (job_id, kind, version desc);

create or replace function public.next_brief_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One writer at a time per job, so two saves can't take the same number.
  perform pg_advisory_xact_lock(hashtextextended(new.job_id::text || new.kind::text, 0));
  select coalesce(max(b.version), 0) + 1 into new.version
  from public.briefs b where b.job_id = new.job_id and b.kind = new.kind;
  new.created_by := auth.uid();
  new.created_at := now();
  if new.file_id is not null and not exists (
    select 1 from public.job_files f where f.id = new.file_id and f.job_id = new.job_id
  ) then
    raise exception 'That file belongs to another job.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function public.next_brief_version() from public, anon, authenticated;

create trigger briefs_next_version
  before insert on public.briefs
  for each row execute function public.next_brief_version();

alter table public.briefs enable row level security;

create policy briefs_select on public.briefs
  for select to authenticated using (public.can_read_job(job_id));

create policy briefs_insert on public.briefs
  for insert to authenticated with check (public.can_add_brief(job_id, kind));

create policy briefs_delete on public.briefs
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Bids
-- ---------------------------------------------------------------------------

create table public.bids (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  vendor text not null check (length(vendor) between 1 and 120),
  director text check (director is null or length(director) <= 120),
  status public.bid_status not null default 'received',
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  received_on date,
  notes text check (notes is null or length(notes) <= 4000),
  file_id uuid references public.job_files (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index bids_job_idx on public.bids (job_id, created_at);

-- Only one awarded bid per job.
create unique index bids_one_award on public.bids (job_id) where status = 'awarded';

create table public.bid_lines (
  bid_id uuid not null references public.bids (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  category public.cost_category not null,
  amount_net numeric(14, 2) not null check (amount_net >= 0 and amount_net < 1000000000),
  note text check (note is null or length(note) <= 300),
  primary key (bid_id, category)
);

create index bid_lines_job_idx on public.bid_lines (job_id);

create or replace function public.bid_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'bids' then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      new.created_at := now();
    else
      new.job_id := old.job_id; -- a bid can't move to another job
    end if;
    new.updated_at := now();
    if new.file_id is not null and not exists (
      select 1 from public.job_files f where f.id = new.file_id and f.job_id = new.job_id
    ) then
      raise exception 'That file belongs to another job.' using errcode = '23503';
    end if;
  else
    -- Lines always carry their bid's job, whatever the client sent.
    select b.job_id into new.job_id from public.bids b where b.id = new.bid_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.bid_guard() from public, anon, authenticated;

create trigger bids_guard
  before insert or update on public.bids
  for each row execute function public.bid_guard();

create trigger bid_lines_guard
  before insert or update on public.bid_lines
  for each row execute function public.bid_guard();

alter table public.bids enable row level security;
alter table public.bid_lines enable row level security;

create policy bids_select on public.bids
  for select to authenticated using (public.can_see_costs(job_id));
create policy bids_insert on public.bids
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy bids_update on public.bids
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy bids_delete on public.bids
  for delete to authenticated using (public.can_edit_job(job_id));

create policy bid_lines_select on public.bid_lines
  for select to authenticated using (public.can_see_costs(job_id));
create policy bid_lines_insert on public.bid_lines
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy bid_lines_update on public.bid_lines
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy bid_lines_delete on public.bid_lines
  for delete to authenticated using (public.can_edit_job(job_id));

-- ---------------------------------------------------------------------------
-- The agency's own costs, added to the bottom line
-- ---------------------------------------------------------------------------

create table public.agency_costs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  label text not null check (length(label) between 1 and 200),
  amount_net numeric(14, 2) not null check (amount_net >= 0 and amount_net < 1000000000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index agency_costs_job_idx on public.agency_costs (job_id, created_at);

alter table public.agency_costs enable row level security;

create policy agency_costs_select on public.agency_costs
  for select to authenticated using (public.can_see_costs(job_id));
create policy agency_costs_insert on public.agency_costs
  for insert to authenticated with check (public.can_edit_job(job_id) and created_by = auth.uid());
create policy agency_costs_delete on public.agency_costs
  for delete to authenticated using (public.can_edit_job(job_id));

-- ---------------------------------------------------------------------------
-- Audit, grants
-- ---------------------------------------------------------------------------

create trigger briefs_audit after insert or delete on public.briefs
  for each row execute function public.write_audit();
create trigger bids_audit after insert or update or delete on public.bids
  for each row execute function public.write_audit();
create trigger agency_costs_audit after insert or delete on public.agency_costs
  for each row execute function public.write_audit();
-- Cost lines change in bulk; the bid's own entry records the save.

revoke all on public.briefs, public.bids, public.bid_lines, public.agency_costs from anon;
-- New tables come with full rights for signed-in users by default; take
-- writes back so only the columns granted below can be set.
revoke insert, update, truncate, references, trigger
  on public.briefs, public.bids, public.bid_lines, public.agency_costs from authenticated;

grant select, delete on public.briefs to authenticated;
grant insert (job_id, kind, body, change_note, file_id) on public.briefs to authenticated;

grant select, delete on public.bids to authenticated;
grant insert (id, job_id, vendor, director, status, currency, received_on, notes, file_id) on public.bids to authenticated;
grant update (vendor, director, status, currency, received_on, notes, file_id) on public.bids to authenticated;

grant select, delete on public.bid_lines to authenticated;
grant insert (bid_id, job_id, category, amount_net, note) on public.bid_lines to authenticated;
grant update (amount_net, note) on public.bid_lines to authenticated;

grant select, delete on public.agency_costs to authenticated;
grant insert (job_id, label, amount_net) on public.agency_costs to authenticated;
