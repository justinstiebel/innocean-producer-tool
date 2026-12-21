-- Phase 3: treatment summaries next to the briefs.
--
-- A treatment is a vendor's file (kind 'treatment') plus a neutral,
-- client-readable summary. Everyone on the job can read them; producers
-- add, summarise and correct them.

create type public.summary_source as enum ('ai', 'manual');

create table public.treatments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  file_id uuid not null references public.job_files (id) on delete cascade,
  vendor text not null check (length(vendor) between 1 and 120),
  bid_id uuid references public.bids (id) on delete set null,
  -- Structured summary; shape checked by the app, size capped here.
  summary jsonb check (summary is null or (jsonb_typeof(summary) = 'object' and pg_column_size(summary) <= 60000)),
  summary_source public.summary_source,
  summarized_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (file_id)
);

create index treatments_job_idx on public.treatments (job_id, created_at);

create or replace function public.treatment_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.job_id := old.job_id;
    new.file_id := old.file_id;
  end if;
  if not exists (
    select 1 from public.job_files f
    where f.id = new.file_id and f.job_id = new.job_id and f.kind = 'treatment'
  ) then
    raise exception 'That file belongs to another job.' using errcode = '23503';
  end if;
  if new.bid_id is not null and not exists (
    select 1 from public.bids b where b.id = new.bid_id and b.job_id = new.job_id
  ) then
    raise exception 'That bid belongs to another job.' using errcode = '23503';
  end if;
  if new.summary is distinct from (case when tg_op = 'UPDATE' then old.summary end) then
    new.summarized_at := case when new.summary is null then null else now() end;
  end if;
  return new;
end;
$$;
revoke execute on function public.treatment_guard() from public, anon, authenticated;

create trigger treatments_guard
  before insert or update on public.treatments
  for each row execute function public.treatment_guard();

alter table public.treatments enable row level security;

create policy treatments_select on public.treatments
  for select to authenticated using (public.can_read_job(job_id));
create policy treatments_insert on public.treatments
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy treatments_update on public.treatments
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy treatments_delete on public.treatments
  for delete to authenticated using (public.can_edit_job(job_id));

create trigger treatments_audit after insert or update or delete on public.treatments
  for each row execute function public.write_audit();

revoke all on public.treatments from anon;
revoke insert, update, truncate, references, trigger on public.treatments from authenticated;
grant select, delete on public.treatments to authenticated;
grant insert (job_id, file_id, vendor, bid_id) on public.treatments to authenticated;
grant update (vendor, bid_id, summary, summary_source) on public.treatments to authenticated;
