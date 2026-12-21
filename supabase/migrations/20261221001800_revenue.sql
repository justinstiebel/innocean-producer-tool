-- Department revenue: the production team now earns money for the agency.
-- Three sources: what the client pays beyond what vendors cost (savings),
-- the agency's own markup and fee lines, and freelance producer margins.
-- Freelancer rates and bookings are for heads of production and admins only.

-- What the client agreed to pay for production, net. Producers set it.
alter table public.jobs
  add column client_price_net numeric(14, 2) check (client_price_net is null or (client_price_net >= 0 and client_price_net < 1000000000));
grant insert (client_price_net), update (client_price_net) on public.jobs to authenticated;

-- Agency lines: markup and fee lines are revenue; cost lines are passed through.
alter table public.agency_costs
  add column kind text not null default 'fee' check (kind in ('markup', 'fee', 'cost'));
grant insert (kind), update (kind) on public.agency_costs to authenticated;

-- ---------------------------------------------------------------------------
-- Freelance producers: bought at one day rate, sold at another
-- ---------------------------------------------------------------------------

create table public.freelancers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  email text check (email is null or length(email) <= 320),
  buy_rate numeric(10, 2) not null check (buy_rate >= 0 and buy_rate < 100000),
  sell_rate numeric(10, 2) not null check (sell_rate >= 0 and sell_rate < 100000),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  notes text check (notes is null or length(notes) <= 2000),
  active boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.freelancer_bookings (
  id uuid primary key default gen_random_uuid(),
  freelancer_id uuid not null references public.freelancers (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  starts_on date,
  ends_on date,
  days_sold numeric(6, 1) not null check (days_sold >= 0 and days_sold < 1000),
  days_worked numeric(6, 1) check (days_worked is null or (days_worked >= 0 and days_worked < 1000)),
  buy_rate numeric(10, 2) not null check (buy_rate >= 0 and buy_rate < 100000),
  sell_rate numeric(10, 2) not null check (sell_rate >= 0 and sell_rate < 100000),
  notes text check (notes is null or length(notes) <= 2000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint booking_dates check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create index freelancer_bookings_job_idx on public.freelancer_bookings (job_id);
create index freelancer_bookings_freelancer_idx on public.freelancer_bookings (freelancer_id, starts_on);

alter table public.freelancers enable row level security;
alter table public.freelancer_bookings enable row level security;

create policy freelancers_head on public.freelancers
  for all to authenticated using (public.sees_all_jobs()) with check (public.sees_all_jobs());
create policy freelancer_bookings_head on public.freelancer_bookings
  for all to authenticated using (public.sees_all_jobs()) with check (public.sees_all_jobs());

revoke all on public.freelancers, public.freelancer_bookings from anon;
revoke insert, update, truncate, references, trigger on public.freelancers, public.freelancer_bookings from authenticated;
grant select, delete on public.freelancers, public.freelancer_bookings to authenticated;
grant insert (name, email, buy_rate, sell_rate, currency, notes, active) on public.freelancers to authenticated;
grant update (name, email, buy_rate, sell_rate, currency, notes, active) on public.freelancers to authenticated;
grant insert (freelancer_id, job_id, starts_on, ends_on, days_sold, days_worked, buy_rate, sell_rate, notes) on public.freelancer_bookings to authenticated;
grant update (starts_on, ends_on, days_sold, days_worked, buy_rate, sell_rate, notes) on public.freelancer_bookings to authenticated;

create trigger freelancers_audit after insert or update or delete on public.freelancers
  for each row execute function public.write_audit();
-- No audit trigger on bookings: the job's activity log is readable by everyone
-- on the job, and the rates must stay with heads of production.
