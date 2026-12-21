-- Phase 5: buyouts. Usage rights bought for a job (actors, voices, music,
-- stock, locations) with what they cover and until when, so producers can see
-- across all jobs what runs out soon. Fees are costs, so only the people who
-- see costs (producers, account, admins) read buyouts; producers write them.

create type public.buyout_kind as enum ('actor', 'voice', 'music', 'stock', 'location', 'other');

create table public.buyouts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind public.buyout_kind not null default 'actor',
  name text not null check (length(name) between 1 and 160),
  holder text check (holder is null or length(holder) <= 160),
  media text[] not null default '{}'
    check (media <@ array['tv', 'online', 'social', 'cinema', 'ooh', 'print', 'radio', 'pos', 'internal', 'all']::text[]),
  territories text check (territories is null or length(territories) <= 200),
  starts_on date not null,
  ends_on date,
  fee numeric(12, 2) check (fee is null or fee >= 0),
  currency char(3) not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  extension_terms text check (extension_terms is null or length(extension_terms) <= 500),
  notes text check (notes is null or length(notes) <= 2000),
  file_id uuid references public.job_files (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

create index buyouts_job_idx on public.buyouts (job_id, ends_on);
create index buyouts_ends_idx on public.buyouts (ends_on);

create or replace function public.buyout_guard()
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
  end if;
  if new.file_id is not null and not exists (
    select 1 from public.job_files f where f.id = new.file_id and f.job_id = new.job_id
  ) then
    raise exception 'That file belongs to another job.' using errcode = '23503';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.buyout_guard() from public, anon, authenticated;

create trigger buyouts_guard
  before insert or update on public.buyouts
  for each row execute function public.buyout_guard();

alter table public.buyouts enable row level security;

create policy buyouts_select on public.buyouts
  for select to authenticated using (public.can_see_costs(job_id));
create policy buyouts_insert on public.buyouts
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy buyouts_update on public.buyouts
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy buyouts_delete on public.buyouts
  for delete to authenticated using (public.can_edit_job(job_id));

create trigger buyouts_audit after insert or update or delete on public.buyouts
  for each row execute function public.write_audit();

revoke all on public.buyouts from anon;
revoke insert, update, truncate, references, trigger on public.buyouts from authenticated;
grant select, delete on public.buyouts to authenticated;
grant insert (job_id, kind, name, holder, media, territories, starts_on, ends_on, fee, currency, extension_terms, notes, file_id)
  on public.buyouts to authenticated;
grant update (kind, name, holder, media, territories, starts_on, ends_on, fee, currency, extension_terms, notes, file_id)
  on public.buyouts to authenticated;
