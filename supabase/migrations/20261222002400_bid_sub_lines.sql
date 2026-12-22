-- The detail lines inside a cost section, as vendors' SCoPE budgets list them
-- (e.g. director, DoP, gaffer under Crew): label, how many, rate.
-- Kept on the section's row so totals, rules and access stay as they are.
alter table public.bid_lines
  add column detail jsonb check (
    detail is null or (jsonb_typeof(detail) = 'array' and jsonb_array_length(detail) <= 60 and octet_length(detail::text) <= 20000)
  );
grant insert (detail), update (detail) on public.bid_lines to authenticated;
