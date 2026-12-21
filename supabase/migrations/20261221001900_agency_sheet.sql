-- The bottom line as a small bidding sheet: each agency line can be
-- quantity x unit x rate. amount_net stays the line total, so everything
-- that adds up costs keeps working.
alter table public.agency_costs
  add column quantity numeric(10, 2) not null default 1 check (quantity >= 0 and quantity < 100000),
  add column unit text not null default 'flat' check (unit in ('flat', 'day', 'hour', 'item', 'percent')),
  add column rate numeric(14, 2) check (rate is null or (rate >= 0 and rate < 1000000000)),
  add column position integer not null default 0 check (position >= 0 and position < 10000);

grant insert (quantity, unit, rate, position), update (quantity, unit, rate, position) on public.agency_costs to authenticated;
