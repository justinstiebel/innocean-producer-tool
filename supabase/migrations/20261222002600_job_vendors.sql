-- Vendors per job: who is considered and invited to pitch, the contact, the
-- creative leads they put forward, and who is accepted. Creative leads are not
-- only directors: each content type (film, photo, social...) has its own kind
-- of lead (director, photographer, creative director...). Filled as the job
-- goes; nothing here is needed to open a job.
create table public.job_vendors (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  company text not null check (length(company) between 1 and 120),
  content_type text not null default 'film' check (content_type in ('film', 'photo', 'social', 'digital', 'audio', 'other')),
  status text not null default 'considering' check (status in ('considering', 'invited', 'accepted', 'not_this_time')),
  contact_name text check (contact_name is null or length(contact_name) <= 120),
  contact_email text check (contact_email is null or (length(contact_email) <= 254 and contact_email ~ '^[^\s<>"@]+@[^\s<>"@]+$')),
  contact_phone text check (contact_phone is null or length(contact_phone) <= 60),
  leads jsonb not null default '[]' check (jsonb_typeof(leads) = 'array' and jsonb_array_length(leads) <= 20 and octet_length(leads::text) <= 8000),
  notes text check (notes is null or length(notes) <= 2000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index job_vendors_job_idx on public.job_vendors (job_id, content_type);

create or replace function public.job_vendor_guard()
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
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.job_vendor_guard() from public, anon, authenticated;

create trigger job_vendors_guard
  before insert or update on public.job_vendors
  for each row execute function public.job_vendor_guard();

alter table public.job_vendors enable row level security;

create policy job_vendors_select on public.job_vendors
  for select to authenticated using (public.can_read_job(job_id));
create policy job_vendors_insert on public.job_vendors
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy job_vendors_update on public.job_vendors
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy job_vendors_delete on public.job_vendors
  for delete to authenticated using (public.can_edit_job(job_id));

create trigger job_vendors_audit after insert or update or delete on public.job_vendors
  for each row execute function public.write_audit();

revoke all on public.job_vendors from anon;
revoke insert, update, truncate, references, trigger on public.job_vendors from authenticated;
grant select, delete on public.job_vendors to authenticated;
grant insert (job_id, company, content_type, status, contact_name, contact_email, contact_phone, leads, notes) on public.job_vendors to authenticated;
grant update (company, content_type, status, contact_name, contact_email, contact_phone, leads, notes) on public.job_vendors to authenticated;
