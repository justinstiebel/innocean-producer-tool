-- Account may upload the client brief, creatives the creative brief.
create or replace function public.can_upload_kind(p_job_id uuid, p_kind public.file_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_edit_job(p_job_id)
      or (public.job_role_of(p_job_id) = 'creative' and p_kind in ('creative_brief', 'script'))
      or (public.job_role_of(p_job_id) = 'account' and p_kind = 'client_brief');
$$;
