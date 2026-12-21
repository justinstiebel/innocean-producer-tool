-- Briefs arrive as documents. A brief version can be a file with no typed
-- text yet; the readable text can come from AI or be typed.

alter type public.file_kind add value if not exists 'client_brief' before 'script';

alter table public.briefs drop constraint if exists briefs_body_check;
alter table public.briefs
  add constraint briefs_body_len check (length(body) <= 20000),
  add constraint briefs_body_or_file check (length(body) > 0 or file_id is not null);

alter table public.briefs add column body_source public.summary_source;

grant insert (body_source) on public.briefs to authenticated;
