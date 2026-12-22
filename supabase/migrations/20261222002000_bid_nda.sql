-- An NDA has to be signed by a production company before anything about
-- the job is sent to it (Justin, 2026-12-22). One date per bid row: the
-- company's main bid carries it.
alter table public.bids add column nda_signed_on date;
grant insert (nda_signed_on) on public.bids to authenticated;
grant update (nda_signed_on) on public.bids to authenticated;
