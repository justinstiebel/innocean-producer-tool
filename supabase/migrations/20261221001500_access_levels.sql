-- Three access levels: regular (sees the jobs they're on), Head of
-- Production (sees and runs every job, plus the overview of all jobs) and
-- admin (all of that, plus people and sign-in). Set only by admins.

alter table public.profiles add column is_head boolean not null default false;

create or replace function public.sees_all_jobs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_admin or p.is_head from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.can_read_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.sees_all_jobs() or public.job_role_of(p_job_id) is not null;
$$;

create or replace function public.can_edit_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.sees_all_jobs() or public.job_role_of(p_job_id) = 'producer';
$$;

create or replace function public.can_see_costs(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.sees_all_jobs() or public.job_role_of(p_job_id) in ('producer', 'account');
$$;

revoke execute on function public.sees_all_jobs() from public, anon;
grant execute on function public.sees_all_jobs() to authenticated;

-- One call sets the level; the last admin can't be removed.
create or replace function public.admin_set_access(p_user uuid, p_access text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do that.' using errcode = '42501';
  end if;
  if p_access not in ('regular', 'head', 'admin') then
    raise exception 'Unknown access level.' using errcode = '22023';
  end if;
  if p_access <> 'admin' and (select count(*) from public.profiles where is_admin) <= 1
     and exists (select 1 from public.profiles where id = p_user and is_admin) then
    raise exception 'There must be at least one admin.' using errcode = '23514';
  end if;
  update public.profiles
     set is_admin = (p_access = 'admin'),
         is_head = (p_access = 'head')
   where id = p_user;
end;
$$;

revoke execute on function public.admin_set_access(uuid, text) from public, anon;
grant execute on function public.admin_set_access(uuid, text) to authenticated;
