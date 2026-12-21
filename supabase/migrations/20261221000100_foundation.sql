-- Phase 1 foundation: people, jobs, job teams, job files, audit trail.
-- Access rules live here (row-level security), not only in the app.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.job_role as enum ('producer', 'account', 'creative', 'viewer');

create type public.job_status as enum (
  'briefing', 'bidding', 'awarded', 'in_production', 'delivered', 'closed'
);

create type public.bidding_mode as enum ('single', 'triple');

create type public.cost_approval as enum ('not_requested', 'requested', 'approved');

create type public.file_kind as enum (
  'creative_brief', 'script', 'production_brief', 'treatment',
  'bid', 'timing', 'contract', 'other'
);

-- ---------------------------------------------------------------------------
-- Who may sign in
-- ---------------------------------------------------------------------------

-- Email domains whose people may sign in (e.g. innocean.eu).
create table public.allowed_email_domains (
  domain text primary key check (domain = lower(domain) and domain !~ '@')
);

-- Single addresses allowed outside those domains (e.g. extern.innocean.eu, CPL).
create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  note text,
  created_at timestamptz not null default now()
);

alter table public.allowed_email_domains enable row level security;
alter table public.allowed_emails enable row level security;
-- No policies: only the service role and the database itself read these.

create or replace function public.email_is_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.allowed_emails e where e.email = lower(p_email))
      or exists (
        select 1 from public.allowed_email_domains d
        where d.domain = split_part(lower(p_email), '@', 2)
      );
$$;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text,
  -- Head of Production level: sees every job. Set by hand, never by the user.
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Every new sign-in gets a profile, but only if the address is allowed.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is null or not public.email_is_allowed(new.email) then
    raise exception 'This email address is not allowed to sign in.'
      using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  job_number text unique check (job_number is null or length(trim(job_number)) > 0),
  title text not null check (length(trim(title)) > 0),
  client text,
  brand text,
  campaign text,
  status public.job_status not null default 'briefing',
  bidding_mode public.bidding_mode not null default 'triple',
  budget_target_net numeric(14, 2) check (budget_target_net is null or budget_target_net >= 0),
  currency char(3) not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  cost_approval public.cost_approval not null default 'not_requested',
  notes text,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.job_members (
  job_id uuid not null references public.jobs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.job_role not null,
  added_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (job_id, user_id)
);

create index job_members_user_idx on public.job_members (user_id);

create table public.job_files (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind public.file_kind not null,
  name text not null check (length(trim(name)) > 0),
  storage_path text not null unique,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  mime_type text,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  -- Files live under a folder named after their job.
  check (split_part(storage_path, '/', 1) = job_id::text)
);

create index job_files_job_idx on public.job_files (job_id, created_at desc);

alter table public.jobs enable row level security;
alter table public.job_members enable row level security;
alter table public.job_files enable row level security;

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse)
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.job_role_of(p_job_id uuid)
returns public.job_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.job_members m
  where m.job_id = p_job_id and m.user_id = auth.uid();
$$;

create or replace function public.can_read_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or public.job_role_of(p_job_id) is not null;
$$;

create or replace function public.can_edit_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or public.job_role_of(p_job_id) = 'producer';
$$;

-- Which file kinds a role may upload. Producers: all. Creatives: their own material.
create or replace function public.can_upload_kind(p_job_id uuid, p_kind public.file_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_edit_job(p_job_id)
      or (public.job_role_of(p_job_id) = 'creative'
          and p_kind in ('creative_brief', 'script'));
$$;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

-- Profiles: any signed-in person can see names and emails (to add teammates).
create policy profiles_select on public.profiles
  for select to authenticated using (true);

create policy profiles_update_self on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Users may change only their name, never is_admin or email.
revoke update on public.profiles from authenticated, anon;
grant update (full_name) on public.profiles to authenticated;

-- Jobs
-- The creator check lets INSERT ... RETURNING see the row before the
-- producer membership (added by an after-trigger) exists.
create policy jobs_select on public.jobs
  for select to authenticated using (public.can_read_job(id) or created_by = auth.uid());

create policy jobs_insert on public.jobs
  for insert to authenticated with check (created_by = auth.uid());

create policy jobs_update on public.jobs
  for update to authenticated
  using (public.can_edit_job(id)) with check (public.can_edit_job(id));

create policy jobs_delete on public.jobs
  for delete to authenticated using (public.is_admin());

-- Members
create policy job_members_select on public.job_members
  for select to authenticated using (public.can_read_job(job_id));

create policy job_members_insert on public.job_members
  for insert to authenticated with check (public.can_edit_job(job_id));

create policy job_members_update on public.job_members
  for update to authenticated
  using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));

create policy job_members_delete on public.job_members
  for delete to authenticated using (public.can_edit_job(job_id));

-- Files
create policy job_files_select on public.job_files
  for select to authenticated using (public.can_read_job(job_id));

create policy job_files_insert on public.job_files
  for insert to authenticated
  with check (uploaded_by = auth.uid() and public.can_upload_kind(job_id, kind));

create policy job_files_delete on public.job_files
  for delete to authenticated using (public.can_edit_job(job_id));

-- ---------------------------------------------------------------------------
-- Job behaviour
-- ---------------------------------------------------------------------------

-- Whoever creates a job becomes its first producer.
create or replace function public.add_creator_as_producer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.job_members (job_id, user_id, role, added_by)
    values (new.id, new.created_by, 'producer', new.created_by)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger jobs_add_creator
  after insert on public.jobs
  for each row execute function public.add_creator_as_producer();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger jobs_touch
  before update on public.jobs
  for each row execute function public.touch_updated_at();

-- A job always keeps at least one producer.
create or replace function public.keep_one_producer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'producer'
     and (tg_op = 'DELETE' or new.role <> 'producer')
     and exists (select 1 from public.jobs j where j.id = old.job_id)
     and not exists (
       select 1 from public.job_members m
       where m.job_id = old.job_id and m.role = 'producer' and m.user_id <> old.user_id
     ) then
    raise exception 'A job needs at least one producer.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger job_members_keep_producer
  before update or delete on public.job_members
  for each row execute function public.keep_one_producer();

-- ---------------------------------------------------------------------------
-- Audit trail: written by triggers only, never edited.
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  job_id uuid references public.jobs (id) on delete set null,
  actor uuid default auth.uid(),
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_job_idx on public.audit_log (job_id, created_at desc);

alter table public.audit_log enable row level security;

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (public.is_admin() or (job_id is not null and public.can_read_job(job_id)));

revoke insert, update, delete on public.audit_log from authenticated, anon;

create or replace function public.write_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_old jsonb;
  v_job uuid;
  v_id text;
  v_details jsonb;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_old := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;

  if tg_table_name = 'jobs' then
    v_job := (v_row ->> 'id')::uuid;
    v_id := v_row ->> 'id';
  elsif tg_table_name = 'job_members' then
    v_job := (v_row ->> 'job_id')::uuid;
    v_id := v_row ->> 'user_id';
  else
    v_job := (v_row ->> 'job_id')::uuid;
    v_id := v_row ->> 'id';
  end if;

  if tg_op = 'UPDATE' then
    -- Only the fields that changed.
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value)), '{}'::jsonb)
      into v_details
      from jsonb_each(v_row) n
      where n.key not in ('updated_at')
        and (v_old -> n.key) is distinct from n.value;
    if v_details = '{}'::jsonb then
      return new;
    end if;
  else
    v_details := v_row;
  end if;

  -- When a job is deleted its rows go with it; keep those entries without the link.
  if not exists (select 1 from public.jobs j where j.id = v_job) then
    v_job := null;
  end if;

  insert into public.audit_log (job_id, actor, action, entity, entity_id, details)
  values (
    v_job,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    v_id,
    v_details
  );

  return coalesce(new, old);
end;
$$;

create trigger jobs_audit
  after insert or update or delete on public.jobs
  for each row execute function public.write_audit();

create trigger job_members_audit
  after insert or update or delete on public.job_members
  for each row execute function public.write_audit();

create trigger job_files_audit
  after insert or delete on public.job_files
  for each row execute function public.write_audit();

-- ---------------------------------------------------------------------------
-- Grants (Supabase gives these by default; stated here so the intent is clear)
-- ---------------------------------------------------------------------------

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.jobs, public.job_members, public.job_files to authenticated;
grant select on public.audit_log to authenticated;
revoke all on public.jobs, public.job_members, public.job_files, public.audit_log, public.profiles from anon;
