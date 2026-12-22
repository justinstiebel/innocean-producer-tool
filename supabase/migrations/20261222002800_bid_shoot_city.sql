-- Where a bid shoots, down to the city: costs differ between two cities of
-- one country, and the what-if page moves bids from city to city.
alter table public.bids
  add column shoot_city text check (shoot_city is null or length(shoot_city) between 1 and 60);
grant insert (shoot_city), update (shoot_city) on public.bids to authenticated;
