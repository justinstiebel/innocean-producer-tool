-- Record everything on a bid so later jobs can compare like for like:
-- where it shoots, how many shoot days, and per cost line how it is
-- counted (days, items, hours) and how many. amount_net stays the line total.
alter table public.bids
  add column shoot_country text check (shoot_country is null or length(shoot_country) between 1 and 60),
  add column shoot_days numeric(5, 1) check (shoot_days is null or (shoot_days >= 0 and shoot_days <= 365));
grant insert (shoot_country, shoot_days), update (shoot_country, shoot_days) on public.bids to authenticated;

alter table public.bid_lines
  add column unit text not null default 'flat' check (unit in ('flat', 'day', 'week', 'hour', 'item')),
  add column quantity numeric(10, 2) check (quantity is null or (quantity > 0 and quantity < 100000));
grant insert (unit, quantity), update (unit, quantity) on public.bid_lines to authenticated;
