-- The Head of Production builds the team (Management › Team), so heads may
-- add and edit people too, alongside admins and producers.
create or replace function public.can_manage_people()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.sees_all_jobs()
      or exists (select 1 from public.job_members m where m.user_id = auth.uid() and m.role = 'producer');
$$;
