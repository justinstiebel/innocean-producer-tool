-- The triple bid sheet's 18 rows. Studio, Hard Drives/Stock/Processing and
-- Animation get their own cost sections; existing rows stay as they are and
-- are split into these rows when read.
alter type public.cost_category add value if not exists 'studio' after 'studio_location';
alter type public.cost_category add value if not exists 'stock' after 'studio';
alter type public.cost_category add value if not exists 'animation' after 'stock';

-- What the sheet's head and foot show per vendor.
alter table public.bids
  add column dop text check (dop is null or length(dop) <= 120),
  add column shoot_dates text check (shoot_dates is null or length(shoot_dates) <= 80),
  add column shoot_format text check (shoot_format is null or length(shoot_format) <= 80),
  add column second_year_net numeric(14, 2) check (second_year_net is null or (second_year_net >= 0 and second_year_net < 1000000000));
grant insert (dop, shoot_dates, shoot_format, second_year_net), update (dop, shoot_dates, shoot_format, second_year_net) on public.bids to authenticated;

-- A budget read from the vendor's PDF brings every line, not a hand-typed few.
alter table public.bid_lines drop constraint if exists bid_lines_detail_check;
alter table public.bid_lines add constraint bid_lines_detail_check check (
  detail is null or (jsonb_typeof(detail) = 'array' and jsonb_array_length(detail) <= 300 and octet_length(detail::text) <= 80000)
);
