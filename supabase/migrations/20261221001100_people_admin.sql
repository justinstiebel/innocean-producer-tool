-- People you work with, saved once and added to any job, even before they
-- have signed in. Plus the admin tools: who is admin and who may sign in.

-- ---------------------------------------------------------------------------
-- People directory
-- ---------------------------------------------------------------------------

create table public.people (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
    check (email = lower(email) and length(email) <= 254 and email ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'),
  full_name text check (full_name is null or length(full_name) <= 200),
  title text check (title is null or length(title) <= 120),
  company text check (company is null or length(company) <= 120),
  phone text check (phone is null or length(phone) <= 40),
  user_id uuid unique references public.profiles (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Everyone who has already signed in is in the directory.
insert into public.people (email, full_name, user_id, created_by)
select email, full_name, id, null from public.profiles
on conflict (email) do nothing;

-- Producers (on any job) and admins look after the directory.
create or replace function public.can_manage_people()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.job_members m where m.user_id = auth.uid() and m.role = 'producer');
$$;
revoke execute on function public.can_manage_people() from public, anon;
grant execute on function public.can_manage_people() to authenticated;

create or replace function public.people_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.email := lower(trim(new.email));
    new.created_by := auth.uid();
    new.created_at := now();
    new.user_id := (select p.id from public.profiles p where p.email = new.email);
  else
    new.email := old.email;
    new.user_id := old.user_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.people_guard() from public, anon, authenticated;

create trigger people_guard
  before insert or update on public.people
  for each row
  when (pg_trigger_depth() = 0)
  execute function public.people_guard();

alter table public.people enable row level security;

create policy people_select on public.people
  for select to authenticated using (true);
create policy people_insert on public.people
  for insert to authenticated with check (public.can_manage_people());
create policy people_update on public.people
  for update to authenticated using (public.can_manage_people()) with check (public.can_manage_people());
create policy people_delete on public.people
  for delete to authenticated using (public.is_admin() and user_id is null);

revoke all on public.people from anon;
revoke insert, update, truncate, references, trigger on public.people from authenticated;
grant select, delete on public.people to authenticated;
grant insert (email, full_name, title, company, phone) on public.people to authenticated;
grant update (full_name, title, company, phone) on public.people to authenticated;

-- ---------------------------------------------------------------------------
-- Invites: someone added to a job before their first sign-in
-- ---------------------------------------------------------------------------

create table public.job_invites (
  job_id uuid not null references public.jobs (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  role public.job_role not null,
  invited_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (job_id, person_id)
);

create index job_invites_person_idx on public.job_invites (person_id);

create or replace function public.invite_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.invited_by := auth.uid();
    new.created_at := now();
    if exists (select 1 from public.people p where p.id = new.person_id and p.user_id is not null) then
      raise exception 'They have signed in already; add them to the team directly.' using errcode = '23514';
    end if;
  else
    new.job_id := old.job_id;
    new.person_id := old.person_id;
    new.invited_by := old.invited_by;
  end if;
  return new;
end;
$$;
revoke execute on function public.invite_guard() from public, anon, authenticated;

create trigger job_invites_guard
  before insert or update on public.job_invites
  for each row execute function public.invite_guard();

alter table public.job_invites enable row level security;

create policy job_invites_select on public.job_invites
  for select to authenticated using (public.can_read_job(job_id));
create policy job_invites_insert on public.job_invites
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy job_invites_update on public.job_invites
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy job_invites_delete on public.job_invites
  for delete to authenticated using (public.can_edit_job(job_id));

create trigger job_invites_audit after insert or update or delete on public.job_invites
  for each row execute function public.write_audit();

revoke all on public.job_invites from anon;
revoke insert, update, truncate, references, trigger on public.job_invites from authenticated;
grant select, delete on public.job_invites to authenticated;
grant insert (job_id, person_id, role) on public.job_invites to authenticated;
grant update (role) on public.job_invites to authenticated;

-- On first sign-in: link the directory entry and turn invites into team places.
create or replace function public.claim_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person uuid;
begin
  insert into public.people (email, full_name, user_id)
  values (new.email, new.full_name, new.id)
  on conflict (email) do update
    set user_id = excluded.user_id,
        full_name = coalesce(public.people.full_name, excluded.full_name),
        updated_at = now()
  returning id into v_person;

  insert into public.job_members (job_id, user_id, role, added_by)
  select i.job_id, new.id, i.role, i.invited_by
  from public.job_invites i
  where i.person_id = v_person
  on conflict (job_id, user_id) do nothing;

  delete from public.job_invites where person_id = v_person;
  return new;
end;
$$;
revoke execute on function public.claim_invites() from public, anon, authenticated;

create trigger profiles_claim_invites
  after insert on public.profiles
  for each row execute function public.claim_invites();

-- ---------------------------------------------------------------------------
-- Admin tools. Each checks is_admin() itself.
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_admin(p_user uuid, p_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  if not p_admin and (select count(*) from public.profiles where is_admin) <= 1
     and exists (select 1 from public.profiles where id = p_user and is_admin) then
    raise exception 'There must be at least one admin.' using errcode = '23514';
  end if;
  update public.profiles set is_admin = p_admin where id = p_user;
end;
$$;

create or replace function public.admin_sign_in_list()
returns table (kind text, value text, note text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  return query
    select 'domain'::text, d.domain, null::text from public.allowed_email_domains d
    union all
    select 'email'::text, e.email, e.note from public.allowed_emails e
    order by 1, 2;
end;
$$;

create or replace function public.admin_allow(p_value text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := lower(trim(p_value));
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  if v ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' and length(v) <= 254 then
    insert into public.allowed_emails (email, note) values (v, left(p_note, 200))
    on conflict (email) do update set note = excluded.note;
  elsif v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and length(v) <= 253 then
    insert into public.allowed_email_domains (domain) values (v) on conflict do nothing;
  else
    raise exception 'Enter an email address or a domain like innocean.eu.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.admin_disallow(p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := lower(trim(p_value));
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  delete from public.allowed_emails where email = v;
  delete from public.allowed_email_domains where domain = v;
end;
$$;

revoke execute on function public.admin_set_admin(uuid, boolean) from public, anon;
revoke execute on function public.admin_sign_in_list() from public, anon;
revoke execute on function public.admin_allow(text, text) from public, anon;
revoke execute on function public.admin_disallow(text) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;
grant execute on function public.admin_sign_in_list() to authenticated;
grant execute on function public.admin_allow(text, text) to authenticated;
grant execute on function public.admin_disallow(text) to authenticated;
