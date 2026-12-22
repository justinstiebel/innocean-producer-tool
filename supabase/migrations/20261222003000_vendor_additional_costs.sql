-- Additional costs that belong to one vendor, as on the triple bid sheet:
-- buyouts and music usage differ per production company, while the pitch
-- fee, car transport and agency travel are the same for every option.
-- bid_id empty = the line counts for every bid.
alter table public.agency_costs
  add column bid_id uuid references public.bids (id) on delete cascade;

create index agency_costs_bid_idx on public.agency_costs (bid_id) where bid_id is not null;

create or replace function public.agency_cost_bid_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bid_id is not null and not exists (
    select 1 from public.bids b where b.id = new.bid_id and b.job_id = new.job_id
  ) then
    raise exception 'That bid belongs to another job.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function public.agency_cost_bid_guard() from public, anon, authenticated;

create trigger agency_costs_bid_guard
  before insert or update of bid_id, job_id on public.agency_costs
  for each row execute function public.agency_cost_bid_guard();

grant insert (bid_id), update (bid_id) on public.agency_costs to authenticated;
