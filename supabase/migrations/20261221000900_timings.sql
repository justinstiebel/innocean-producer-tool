-- Phase 4: the job's timings (meetings, deadlines, shoot days, deliveries).
-- Everyone on the job reads them; producers plan them. Invites go out as
-- calendar files from the producer's own calendar, so no mail is sent here.

create type public.timing_kind as enum ('meeting', 'deadline', 'shoot', 'delivery', 'review', 'other');

create table public.timings (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind public.timing_kind not null default 'meeting',
  title text not null check (length(title) between 1 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  location text check (location is null or length(location) <= 200),
  notes text check (notes is null or length(notes) <= 2000),
  attendees text[] not null default '{}'
    check (cardinality(attendees) <= 40 and array_to_string(attendees, ',') !~ '[\s<>"]'),
  sequence integer not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

create index timings_job_idx on public.timings (job_id, starts_at);

create or replace function public.timing_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.sequence := 0;
  else
    new.job_id := old.job_id;
    -- Calendar apps update an invite only when its sequence goes up.
    new.sequence := old.sequence + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.timing_guard() from public, anon, authenticated;

create trigger timings_guard
  before insert or update on public.timings
  for each row execute function public.timing_guard();

alter table public.timings enable row level security;

create policy timings_select on public.timings
  for select to authenticated using (public.can_read_job(job_id));
create policy timings_insert on public.timings
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy timings_update on public.timings
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy timings_delete on public.timings
  for delete to authenticated using (public.can_edit_job(job_id));

create trigger timings_audit after insert or update or delete on public.timings
  for each row execute function public.write_audit();

revoke all on public.timings from anon;
revoke insert, update, truncate, references, trigger on public.timings from authenticated;
grant select, delete on public.timings to authenticated;
grant insert (job_id, kind, title, starts_at, ends_at, all_day, location, notes, attendees) on public.timings to authenticated;
grant update (kind, title, starts_at, ends_at, all_day, location, notes, attendees) on public.timings to authenticated;
