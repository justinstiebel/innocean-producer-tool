-- The NDA is INNOCEAN's own document; per vendor only a few things change:
-- who it goes to (company and address), where and when it is signed, and who signs.
alter table public.bids
  add column nda_address text check (nda_address is null or length(nda_address) <= 500),
  add column nda_place text check (nda_place is null or length(nda_place) <= 120),
  add column nda_signatory text check (nda_signatory is null or length(nda_signatory) <= 120),
  add column nda_signatory_title text check (nda_signatory_title is null or length(nda_signatory_title) <= 120),
  add column nda_sent_on date;
grant insert (nda_address, nda_place, nda_signatory, nda_signatory_title, nda_sent_on),
  update (nda_address, nda_place, nda_signatory, nda_signatory_title, nda_sent_on) on public.bids to authenticated;
