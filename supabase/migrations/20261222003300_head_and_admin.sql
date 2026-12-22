-- Head of Production and admin together (Justin, 2026-12-22): Fabian runs the
-- department and the tool, so one person can hold both.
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
  if p_access not in ('regular', 'head', 'admin', 'head_admin') then
    raise exception 'Unknown access level.' using errcode = '22023';
  end if;
  if p_access not in ('admin', 'head_admin') and (select count(*) from public.profiles where is_admin) <= 1
     and exists (select 1 from public.profiles where id = p_user and is_admin) then
    raise exception 'There must be at least one admin.' using errcode = '23514';
  end if;
  update public.profiles
     set is_admin = p_access in ('admin', 'head_admin'),
         is_head = p_access in ('head', 'head_admin')
   where id = p_user;
end;
$$;

revoke execute on function public.admin_set_access(uuid, text) from public, anon;
grant execute on function public.admin_set_access(uuid, text) to authenticated;
