-- Private bucket for job files. Objects live at <job_id>/<file>.
-- The same job access rules as the job_files table apply.

insert into storage.buckets (id, name, public, file_size_limit)
values ('job-files', 'job-files', false, 104857600) -- 100 MB per file
on conflict (id) do nothing;

create or replace function public.job_id_from_path(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

create policy job_files_storage_read on storage.objects
  for select to authenticated
  using (bucket_id = 'job-files' and public.can_read_job(public.job_id_from_path(name)));

-- Uploading needs a role that may upload something; the job_files row
-- then decides which kind it may be.
create policy job_files_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'job-files'
    and (
      public.can_edit_job(public.job_id_from_path(name))
      or public.job_role_of(public.job_id_from_path(name)) = 'creative'
    )
  );

create policy job_files_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'job-files' and public.can_edit_job(public.job_id_from_path(name)));
