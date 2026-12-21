-- Timings as a shared calendar: each date says whose it is (null = the
-- agency's own, otherwise the vendor's name), and dates imported from a
-- vendor's calendar file keep their UID so a new upload updates them.

alter table public.timings
  add column source text check (source is null or length(source) between 1 and 120),
  add column external_uid text check (external_uid is null or length(external_uid) between 1 and 300);

create unique index timings_external_uid_idx on public.timings (job_id, source, external_uid)
  where external_uid is not null;
create index timings_source_idx on public.timings (job_id, source);

grant insert (source, external_uid) on public.timings to authenticated;
grant update (source) on public.timings to authenticated;
