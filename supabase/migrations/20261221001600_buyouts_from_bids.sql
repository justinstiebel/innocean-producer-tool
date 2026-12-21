-- Buyouts only come from bids. A bid is either a main bid or a follow-up to
-- one. The assistant (or a producer) proposes buyout lines from a bid; a
-- producer accepts, edits or rejects each one, and only accepted ones enter
-- the tracker. A follow-up bid can propose a change to an existing buyout.

-- ---------------------------------------------------------------------------
-- Main and follow-up bids
-- ---------------------------------------------------------------------------

alter table public.bids
  add column kind text not null default 'main' check (kind in ('main', 'follow_up')),
  add column follows_bid_id uuid references public.bids (id) on delete set null,
  add constraint bids_follow_up_has_parent check (kind = 'main' or follows_bid_id is not null),
  add constraint bids_not_own_parent check (follows_bid_id is null or follows_bid_id <> id);

create or replace function public.bid_follow_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'main' then
    new.follows_bid_id := null;
  elsif not exists (
    select 1 from public.bids b
     where b.id = new.follows_bid_id and b.job_id = new.job_id and b.kind = 'main'
  ) then
    raise exception 'A follow-up bid must follow a main bid on the same job.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function public.bid_follow_guard() from public, anon, authenticated;

create trigger bids_follow_guard
  before insert or update of kind, follows_bid_id on public.bids
  for each row execute function public.bid_follow_guard();

grant insert (kind, follows_bid_id) on public.bids to authenticated;
grant update (kind, follows_bid_id) on public.bids to authenticated;

-- ---------------------------------------------------------------------------
-- Buyouts carry the bid they came from
-- ---------------------------------------------------------------------------

alter table public.buyouts
  add column bid_id uuid references public.bids (id) on delete set null;

create index buyouts_bid_idx on public.buyouts (bid_id);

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
    -- New buyouts only come from a bid.
    if new.bid_id is null then
      raise exception 'A buyout has to come from a bid.' using errcode = '23514';
    end if;
  else
    new.job_id := old.job_id;
  end if;
  if new.bid_id is not null and not exists (
    select 1 from public.bids b where b.id = new.bid_id and b.job_id = new.job_id
  ) then
    raise exception 'That bid belongs to another job.' using errcode = '23503';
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

grant insert (bid_id) on public.buyouts to authenticated;
grant update (bid_id) on public.buyouts to authenticated;

-- ---------------------------------------------------------------------------
-- Proposals: bid lines that are (or may be) buyouts, waiting for a producer
-- ---------------------------------------------------------------------------

create table public.buyout_proposals (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  bid_id uuid not null references public.bids (id) on delete cascade,
  line text not null check (length(line) between 1 and 500),
  verdict text not null default 'buyout' check (verdict in ('buyout', 'unsure')),
  reason text check (reason is null or length(reason) <= 500),
  kind public.buyout_kind not null default 'other',
  name text not null check (length(name) between 1 and 160),
  holder text check (holder is null or length(holder) <= 160),
  media text[] not null default '{}'
    check (media <@ array['tv', 'online', 'social', 'cinema', 'ooh', 'print', 'radio', 'pos', 'internal', 'all']::text[]),
  territories text check (territories is null or length(territories) <= 200),
  term_months integer check (term_months is null or term_months between 1 and 240),
  starts_on date,
  ends_on date,
  fee numeric(12, 2) check (fee is null or fee >= 0),
  renewal_terms text check (renewal_terms is null or length(renewal_terms) <= 500),
  replaces_buyout_id uuid references public.buyouts (id) on delete set null,
  source text not null default 'ai' check (source in ('ai', 'producer')),
  status text not null default 'proposed' check (status in ('proposed', 'accepted', 'rejected')),
  buyout_id uuid references public.buyouts (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create index buyout_proposals_job_idx on public.buyout_proposals (job_id, status);
create index buyout_proposals_bid_idx on public.buyout_proposals (bid_id);

create or replace function public.buyout_proposal_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select b.job_id into new.job_id from public.bids b where b.id = new.bid_id;
    new.created_by := auth.uid();
    new.created_at := now();
    new.status := 'proposed';
    new.buyout_id := null;
    new.decided_by := null;
    new.decided_at := null;
  else
    new.job_id := old.job_id;
    new.bid_id := old.bid_id;
    if new.status is distinct from old.status then
      new.decided_by := auth.uid();
      new.decided_at := now();
    end if;
  end if;
  if new.replaces_buyout_id is not null and not exists (
    select 1 from public.buyouts b where b.id = new.replaces_buyout_id and b.job_id = new.job_id
  ) then
    raise exception 'That buyout belongs to another job.' using errcode = '23503';
  end if;
  if new.buyout_id is not null and not exists (
    select 1 from public.buyouts b where b.id = new.buyout_id and b.job_id = new.job_id
  ) then
    raise exception 'That buyout belongs to another job.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function public.buyout_proposal_guard() from public, anon, authenticated;

create trigger buyout_proposals_guard
  before insert or update on public.buyout_proposals
  for each row execute function public.buyout_proposal_guard();

create trigger buyout_proposals_audit
  after insert or update or delete on public.buyout_proposals
  for each row execute function public.write_audit();

alter table public.buyout_proposals enable row level security;

create policy buyout_proposals_select on public.buyout_proposals
  for select to authenticated using (public.can_see_costs(job_id));
create policy buyout_proposals_insert on public.buyout_proposals
  for insert to authenticated with check (public.can_edit_job(job_id));
create policy buyout_proposals_update on public.buyout_proposals
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy buyout_proposals_delete on public.buyout_proposals
  for delete to authenticated using (public.can_edit_job(job_id) and status = 'proposed');

revoke all on public.buyout_proposals from anon;
revoke insert, update, truncate, references, trigger on public.buyout_proposals from authenticated;
grant select, delete on public.buyout_proposals to authenticated;
grant insert (bid_id, line, verdict, reason, kind, name, holder, media, territories, term_months, starts_on, ends_on, fee, renewal_terms, replaces_buyout_id, source)
  on public.buyout_proposals to authenticated;
grant update (status, buyout_id) on public.buyout_proposals to authenticated;
