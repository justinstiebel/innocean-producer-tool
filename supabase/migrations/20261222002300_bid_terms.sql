-- Real INNOCEAN files: bid letters carry terms, cost lines can be excluded or
-- quoted separately, briefs run to ~30,000 characters and usage rights list
-- many countries.
alter table public.bids
  add column offer_valid_until date,
  add column discount_net numeric(14, 2) check (discount_net is null or (discount_net >= 0 and discount_net < 1000000000)),
  add column weather_day_net numeric(14, 2) check (weather_day_net is null or (weather_day_net >= 0 and weather_day_net < 1000000000)),
  add column payment_terms text check (payment_terms is null or length(payment_terms) <= 1000),
  add column exclusions text check (exclusions is null or length(exclusions) <= 4000);
grant insert (offer_valid_until, discount_net, weather_day_net, payment_terms, exclusions),
  update (offer_valid_until, discount_net, weather_day_net, payment_terms, exclusions) on public.bids to authenticated;

-- quoted: the amount is in the bid; excluded: the vendor leaves it out;
-- separate: quoted in another document (often buyouts), not in this total.
alter table public.bid_lines
  add column line_status text not null default 'quoted' check (line_status in ('quoted', 'excluded', 'separate'));
grant insert (line_status), update (line_status) on public.bid_lines to authenticated;

alter table public.briefs drop constraint if exists briefs_body_len;
alter table public.briefs drop constraint if exists briefs_body_check;
alter table public.briefs add constraint briefs_body_len check (length(body) <= 60000);

alter table public.buyouts drop constraint if exists buyouts_territories_check;
alter table public.buyouts add constraint buyouts_territories_check check (territories is null or length(territories) <= 2000);
alter table public.buyout_proposals drop constraint if exists buyout_proposals_territories_check;
alter table public.buyout_proposals add constraint buyout_proposals_territories_check check (territories is null or length(territories) <= 2000);
