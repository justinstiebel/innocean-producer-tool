-- A short AI read on where each job stands, for the all-jobs overview.
-- Written by heads and admins; read by anyone who can see the job.

create table public.job_ai_status (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  summary text not null check (length(summary) between 1 and 1200),
  generated_at timestamptz not null default now(),
  generated_by uuid default auth.uid() references public.profiles (id) on delete set null
);

alter table public.job_ai_status enable row level security;

create policy job_ai_status_select on public.job_ai_status
  for select to authenticated using (public.can_read_job(job_id));
create policy job_ai_status_insert on public.job_ai_status
  for insert to authenticated with check (public.sees_all_jobs() and generated_by = auth.uid());
create policy job_ai_status_update on public.job_ai_status
  for update to authenticated using (public.sees_all_jobs()) with check (public.sees_all_jobs() and generated_by = auth.uid());

revoke all on public.job_ai_status from anon;
revoke insert, update, delete, truncate, references, trigger on public.job_ai_status from authenticated;
grant select on public.job_ai_status to authenticated;
grant insert (job_id, summary, generated_at, generated_by) on public.job_ai_status to authenticated;
grant update (summary, generated_at, generated_by) on public.job_ai_status to authenticated;
