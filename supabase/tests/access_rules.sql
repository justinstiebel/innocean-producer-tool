-- Access rule tests. Run with supabase/tests/run.sh (plain Postgres 16).
\set ON_ERROR_STOP on
\set QUIET on

create or replace function pg_temp.check(ok boolean, label text) returns void
language plpgsql as $$
begin
  if not coalesce(ok, false) then
    raise exception 'FAIL: %', label;
  end if;
  raise notice 'ok - %', label;
end;
$$;

-- Runs a statement that must be refused.
create or replace function pg_temp.refused(stmt text, label text) returns void
language plpgsql as $$
declare
  n bigint;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when others then
    raise notice 'ok - % (refused: %)', label, sqlerrm;
    return;
  end;
  if n = 0 then
    raise notice 'ok - % (no rows touched)', label;
    return;
  end if;
  raise exception 'FAIL: % (statement went through)', label;
end;
$$;

grant execute on function pg_temp.check(boolean, text) to authenticated, anon;
grant execute on function pg_temp.refused(text, text) to authenticated, anon;

-- People ----------------------------------------------------------------------
insert into public.allowed_emails (email) values ('freelancer@example.com');

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'Head@innocean.eu', '{"full_name":"Head of Production"}'),
  ('00000000-0000-0000-0000-0000000000b1', 'producer@innocean.eu', '{"name":"Pia Producer"}'),
  ('00000000-0000-0000-0000-0000000000c1', 'account@innocean.eu', '{}'),
  ('00000000-0000-0000-0000-0000000000d1', 'creative@innocean.eu', '{}'),
  ('00000000-0000-0000-0000-0000000000e1', 'outsider@innocean.eu', '{}'),
  ('00000000-0000-0000-0000-0000000000f1', 'freelancer@example.com', '{}');

update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000a1';

select pg_temp.check((select count(*) = 6 from public.profiles), 'allowed sign-ins get a profile');
select pg_temp.check((select email = 'head@innocean.eu' from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'emails are stored lower-case');
select pg_temp.check((select full_name = 'Pia Producer' from public.profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'name taken from the sign-in provider');
select pg_temp.refused($$insert into auth.users (email) values ('someone@gmail.com')$$, 'unknown email domain cannot sign in');
select pg_temp.check((select public.custom_access_token_hook('{"authentication_method":"password","claims":{}}') ? 'error'), 'password sign-ins get no session');
select pg_temp.check((select not (public.custom_access_token_hook('{"authentication_method":"otp","claims":{}}') ? 'error')), 'email-link sign-ins get a session');
select pg_temp.refused($$update auth.users set email = 'me@gmail.com' where email = 'account@innocean.eu'$$, 'email cannot change to a non-allowed address');
update auth.users set email = 'Freelancer.New@innocean.eu' where email = 'freelancer@example.com';
select pg_temp.check((select email = 'freelancer.new@innocean.eu' from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), 'profile follows an allowed email change');
set role anon;
select pg_temp.refused($$select public.email_is_allowed('anyone@innocean.eu')$$, 'anonymous visitors cannot query the sign-in allowlist');
select pg_temp.refused($$select public.is_admin()$$, 'anonymous visitors cannot call access helpers');
select pg_temp.refused($$select public.custom_access_token_hook('{}')$$, 'the auth hook is not callable through the API');
reset role;

-- Producer creates a job ------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;

insert into public.jobs (id, job_number, title, client, brand, campaign, budget_target_net)
values ('11111111-1111-1111-1111-111111111111', 'HMEAVA27-0001', 'Launch film', 'Hyundai Motor Europe', 'Hyundai', 'TUCSON', 250000)
returning id \gset

select pg_temp.check((select role = 'producer' from public.job_members where job_id = '11111111-1111-1111-1111-111111111111' and user_id = auth.uid()), 'creator becomes producer');

insert into public.job_members (job_id, user_id, role) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000c1', 'account'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000d1', 'creative');
select pg_temp.refused($$insert into public.jobs (title) values ('No number')$$, 'a job needs a job number');
select pg_temp.refused($$insert into public.jobs (job_number, title) values ('kskbpe26 501', 'Bad number')$$, 'job numbers must be in Account''s format');
select pg_temp.refused($$insert into public.jobs (job_number, title) values ('HMEAVA27-0001', 'Duplicate')$$, 'job numbers are unique');
insert into public.jobs (job_number, title) values ('KSKBPE26-501', 'Format check');
select pg_temp.check(true, 'Account''s format is accepted');
select pg_temp.check((select count(*) = 3 from public.job_members where job_id = '11111111-1111-1111-1111-111111111111'), 'producer adds team members');

update public.jobs set status = 'bidding' where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select status = 'bidding' from public.jobs where id = '11111111-1111-1111-1111-111111111111'), 'producer edits the job');

insert into storage.objects (bucket_id, name, metadata)
values ('job-files', '11111111-1111-1111-1111-111111111111/a.pdf', '{"size": 2048, "mimetype": "application/pdf"}');
-- Stored objects for the refused-upload checks below, so they fail on the
-- access rules rather than on a missing file.
insert into storage.objects (bucket_id, name, metadata) values
  ('job-files', '11111111-1111-1111-1111-111111111111/s.pdf', '{"size": 1}'),
  ('job-files', '11111111-1111-1111-1111-111111111111/b.pdf', '{"size": 1}');
insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
values ('11111111-1111-1111-1111-111111111111', 'bid', 'Bid A v1.pdf', '11111111-1111-1111-1111-111111111111/a.pdf', auth.uid());
select pg_temp.check((select count(*) = 1 from public.job_files), 'producer uploads a bid');
select pg_temp.check((select size_bytes = 2048 and mime_type = 'application/pdf' from public.job_files), 'file size and type come from storage');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
  values ('11111111-1111-1111-1111-111111111111', 'bid', 'ghost', '11111111-1111-1111-1111-111111111111/ghost.pdf', auth.uid())$$, 'file row needs a stored file');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by, size_bytes)
  values ('11111111-1111-1111-1111-111111111111', 'bid', 'x', '11111111-1111-1111-1111-111111111111/a.pdf', auth.uid(), 1)$$, 'file size cannot be set by hand');
select pg_temp.refused($$update public.jobs set created_by = '00000000-0000-0000-0000-0000000000e1'$$, 'job creator cannot be rewritten');
select pg_temp.refused($$update public.jobs set created_at = '2000-01-01'$$, 'job timestamps cannot be rewritten');
select pg_temp.refused($$update public.jobs set notes = repeat('x', 5000)$$, 'over-long notes are refused');
select pg_temp.refused($$insert into public.job_members (job_id, user_id, role, added_by) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e1', 'viewer', '00000000-0000-0000-0000-0000000000a1')$$, 'added_by cannot be spoofed');
select pg_temp.check((select added_by = '00000000-0000-0000-0000-0000000000b1' from public.job_members where user_id = '00000000-0000-0000-0000-0000000000c1'), 'added_by records the real person');
select pg_temp.refused($$select public.email_is_allowed('anyone@innocean.eu')$$, 'signed-in people cannot query the sign-in allowlist');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
  values ('11111111-1111-1111-1111-111111111111', 'bid', 'x', 'not-the-job/x.pdf', auth.uid())$$, 'file must sit in its job folder');

select pg_temp.refused($$delete from public.job_members where user_id = '00000000-0000-0000-0000-0000000000b1'$$, 'last producer cannot leave');
select pg_temp.refused($$delete from public.jobs where id = '11111111-1111-1111-1111-111111111111'$$, 'producer cannot delete a job');
select pg_temp.refused($$update public.profiles set is_admin = true where id = auth.uid()$$, 'nobody makes themselves admin');
update public.profiles set full_name = 'Pia P.' where id = auth.uid();
select pg_temp.check((select full_name = 'Pia P.' from public.profiles where id = auth.uid()), 'people edit their own name');
select pg_temp.refused($$insert into public.audit_log (action, entity) values ('fake', 'jobs')$$, 'audit trail cannot be written by hand');

reset role;

-- Account person --------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.jobs), 'account sees their job');
select pg_temp.check((select count(*) = 1 from public.job_files), 'account sees job files');
select pg_temp.refused($$update public.jobs set title = 'changed' where id = '11111111-1111-1111-1111-111111111111'$$, 'account cannot edit the job');
select pg_temp.refused($$insert into public.job_members (job_id, user_id, role) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e1', 'viewer')$$, 'account cannot add people');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by) values ('11111111-1111-1111-1111-111111111111', 'script', 's', '11111111-1111-1111-1111-111111111111/s.pdf', auth.uid())$$, 'account cannot upload');
reset role;

-- Creative --------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
insert into storage.objects (bucket_id, name, metadata) values ('job-files', '11111111-1111-1111-1111-111111111111/script.pdf', '{"size": 10, "mimetype": "application/pdf"}');
insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
values ('11111111-1111-1111-1111-111111111111', 'script', 'Script v2.pdf', '11111111-1111-1111-1111-111111111111/script.pdf', auth.uid());
select pg_temp.check((select count(*) = 2 from public.job_files), 'creative uploads a script');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by) values ('11111111-1111-1111-1111-111111111111', 'bid', 'b', '11111111-1111-1111-1111-111111111111/b.pdf', auth.uid())$$, 'creative cannot upload a bid');
select pg_temp.refused($$delete from public.job_files$$, 'creative cannot delete files');
reset role;

-- Phase 2: briefs, bids, agency costs -------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
insert into public.briefs (job_id, kind, body) values ('11111111-1111-1111-1111-111111111111', 'production_brief', 'Two 30s films, shoot in March.');
insert into public.briefs (job_id, kind, body, change_note) values ('11111111-1111-1111-1111-111111111111', 'production_brief', 'Two 30s films and one 15s cut-down.', 'Added cut-down');
select pg_temp.check((select array_agg(version order by version) = '{1,2}' from public.briefs where kind = 'production_brief'), 'brief saves become numbered versions');
select pg_temp.check((select created_by = auth.uid() from public.briefs where version = 2), 'brief author is the real person');
select pg_temp.refused($$update public.briefs set body = 'rewritten'$$, 'old brief versions cannot be changed');
select pg_temp.refused($$insert into public.briefs (job_id, kind, body, version) values ('11111111-1111-1111-1111-111111111111', 'client_brief', 'x', 9)$$, 'brief version cannot be set by hand');

insert into public.bids (id, job_id, vendor, director) values
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111111', 'North Films', 'A. Director'),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111111', 'South Pictures', null);
insert into public.bid_lines (bid_id, job_id, category, amount_net) values
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111111', 'crew', 50000),
  ('22222222-2222-2222-2222-222222222202', '00000000-0000-0000-0000-000000000000', 'crew', 60000);
select pg_temp.check((select bool_and(job_id = '11111111-1111-1111-1111-111111111111') from public.bid_lines), 'cost lines always carry their bid''s job');
update public.bids set status = 'awarded' where id = '22222222-2222-2222-2222-222222222201';
select pg_temp.refused($$update public.bids set status = 'awarded' where id = '22222222-2222-2222-2222-222222222202'$$, 'only one bid can be awarded');
select pg_temp.refused($$update public.bids set job_id = gen_random_uuid()$$, 'a bid cannot move to another job');
select pg_temp.refused($$insert into public.bid_lines (bid_id, job_id, category, amount_net) values ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111111', 'talent', -5)$$, 'negative costs are refused');
insert into public.agency_costs (job_id, label, amount_net) values ('11111111-1111-1111-1111-111111111111', 'Agency producer travel', 1800);
select pg_temp.check((select count(*) = 1 from public.agency_costs), 'producer adds agency costs');
insert into public.agency_costs (job_id, bid_id, label, amount_net) values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222202', 'Buyout principals', 9800);
select pg_temp.check((select count(*) = 1 from public.agency_costs where bid_id is not null), 'producer adds a line for one vendor');
delete from public.agency_costs where bid_id is not null;
select pg_temp.refused($$insert into public.agency_costs (job_id, bid_id, label, amount_net) values ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'Stray', 1)$$, 'a vendor line needs a bid of the same job');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.check((select count(*) = 2 from public.bids), 'account sees the bids');
select pg_temp.check((select count(*) = 1 from public.agency_costs), 'account sees agency costs');
select pg_temp.refused($$update public.bids set vendor = 'x'$$, 'account cannot change bids');
select pg_temp.refused($$insert into public.briefs (job_id, kind, body) values ('11111111-1111-1111-1111-111111111111', 'production_brief', 'x')$$, 'account cannot write the production brief');
insert into public.briefs (job_id, kind, body) values ('11111111-1111-1111-1111-111111111111', 'client_brief', 'Client wants a family story.');
select pg_temp.check(true, 'account adds the client brief');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.check((select count(*) = 3 from public.briefs), 'creative reads the briefs');
select pg_temp.check((select count(*) = 0 from public.bids), 'creative does not see bids');
select pg_temp.check((select count(*) = 0 from public.bid_lines), 'creative does not see cost lines');
select pg_temp.check((select count(*) = 0 from public.agency_costs), 'creative does not see agency costs');
insert into public.briefs (job_id, kind, body) values ('11111111-1111-1111-1111-111111111111', 'creative_brief', 'Warm, real, no CGI.');
select pg_temp.check(true, 'creative adds the creative brief');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.briefs) and (select count(*) = 0 from public.bids), 'outsider sees no briefs or bids');
select pg_temp.refused($$insert into public.bids (job_id, vendor) values ('11111111-1111-1111-1111-111111111111', 'Sneaky')$$, 'outsider cannot add a bid');
reset role;

-- Phase 3: treatments ------------------------------------------------------------
insert into storage.objects (bucket_id, name, metadata)
values ('job-files', '11111111-1111-1111-1111-111111111111/t.pdf', '{"size": 4096, "mimetype": "application/pdf"}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
insert into public.job_files (id, job_id, kind, name, storage_path, uploaded_by)
values ('33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111111', 'treatment', 'North treatment.pdf', '11111111-1111-1111-1111-111111111111/t.pdf', auth.uid());
insert into public.treatments (job_id, file_id, vendor, bid_id)
values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333301', 'North Films', '22222222-2222-2222-2222-222222222201');
select pg_temp.check((select created_by = auth.uid() from public.treatments), 'producer adds a treatment');
select pg_temp.refused($$insert into public.treatments (job_id, file_id, vendor) values ('11111111-1111-1111-1111-111111111111', (select id from public.job_files where kind = 'bid' limit 1), 'X')$$, 'only treatment files can be treatments');
update public.treatments set summary = '{"logline": "A family drives to the coast at dawn."}', summary_source = 'ai';
select pg_temp.check((select summarized_at is not null from public.treatments), 'saving a summary stamps the time');
select pg_temp.refused($$update public.treatments set file_id = (select id from public.job_files where kind = 'bid' limit 1)$$, 'a treatment cannot switch files');
select pg_temp.refused($$update public.treatments set summary = '[1,2]'$$, 'summary must be an object');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.treatments), 'creative reads treatment summaries');
select pg_temp.refused($$update public.treatments set summary = '{"logline": "x"}'$$, 'creative cannot change summaries');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.refused($$insert into public.treatments (job_id, file_id, vendor) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333301', 'Again')$$, 'account cannot add treatments');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.treatments), 'outsider sees no treatments');
reset role;

-- Phase 4: timings -----------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
insert into public.timings (job_id, kind, title, starts_at, ends_at, attendees)
values ('11111111-1111-1111-1111-111111111111', 'meeting', 'PPM', '2027-03-01 09:00+01', '2027-03-01 11:00+01', '{anna@innocean.eu}');
select pg_temp.check((select sequence = 0 and created_by = auth.uid() from public.timings), 'producer adds a date');
update public.timings set starts_at = '2027-03-02 09:00+01', ends_at = '2027-03-02 11:00+01';
select pg_temp.check((select sequence = 1 from public.timings), 'moving a date raises its invite sequence');
select pg_temp.refused($$update public.timings set ends_at = '2027-01-01 00:00+01'$$, 'a date cannot end before it starts');
select pg_temp.refused($$update public.timings set attendees = '{"x@y.z, evil <a@b>"}'$$, 'attendees must be plain addresses');
select pg_temp.refused($$update public.timings set sequence = 0$$, 'invite sequence is not set by hand');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.timings), 'creative sees the timings');
select pg_temp.refused($$insert into public.timings (job_id, title, starts_at) values ('11111111-1111-1111-1111-111111111111', 'Sneaky', now())$$, 'creative cannot add dates');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.timings), 'outsider sees no timings');
reset role;

-- Phase 5: buyouts -----------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
select pg_temp.refused($$insert into public.buyouts (job_id, name, starts_on) values ('11111111-1111-1111-1111-111111111111', 'By hand', '2027-01-01')$$, 'a buyout cannot be added without a bid');
insert into public.buyouts (job_id, bid_id, kind, name, holder, media, territories, starts_on, ends_on, fee)
values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'actor', 'Lead actress', 'Agentur X', '{tv,online}', 'DACH', '2027-03-01', '2028-02-29', 12000);
select pg_temp.check((select created_by = auth.uid() from public.buyouts), 'producer adds a buyout');
select pg_temp.refused($$update public.buyouts set ends_on = '2026-01-01'$$, 'a buyout cannot end before it starts');
select pg_temp.refused($$update public.buyouts set media = '{billboards}'$$, 'media must be a known channel');
select pg_temp.refused($$update public.buyouts set created_by = '00000000-0000-0000-0000-0000000000a1'$$, 'author is not set by hand');
select pg_temp.refused($$update public.buyouts set fee = -5$$, 'fees cannot be negative');
update public.buyouts set ends_on = '2028-03-31';
select pg_temp.check((select ends_on = '2028-03-31' from public.buyouts), 'producer changes the period');
-- Proposals from a bid
insert into public.buyout_proposals (bid_id, line, kind, name, media, term_months)
values ('22222222-2222-2222-2222-222222222201', 'Talent usage, 12 months online EU', 'actor', 'Lead actor', '{online}', 12);
select pg_temp.check((select job_id = '11111111-1111-1111-1111-111111111111' and status = 'proposed' and created_by = auth.uid() from public.buyout_proposals), 'a proposal takes its job from the bid');
select pg_temp.refused($$update public.buyout_proposals set name = 'Changed'$$, 'proposal content is not edited after the fact');
update public.buyout_proposals set status = 'rejected';
select pg_temp.check((select decided_by = auth.uid() and decided_at is not null from public.buyout_proposals), 'deciding stamps who and when');
select pg_temp.refused($$delete from public.buyout_proposals$$, 'decided proposals stay on record');
select pg_temp.refused($$insert into public.bids (job_id, vendor, kind) values ('11111111-1111-1111-1111-111111111111', 'Orphan add-on', 'follow_up')$$, 'a follow-up bid needs a main bid');
insert into public.bids (job_id, vendor, kind, follows_bid_id) values ('11111111-1111-1111-1111-111111111111', 'North Films', 'follow_up', '22222222-2222-2222-2222-222222222201');
select pg_temp.check((select count(*) = 1 from public.bids where kind = 'follow_up'), 'producer adds a follow-up bid');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.buyouts), 'account sees the buyouts');
select pg_temp.refused($$insert into public.buyouts (job_id, name, starts_on) values ('11111111-1111-1111-1111-111111111111', 'Sneaky', '2027-01-01')$$, 'account cannot add buyouts');
select pg_temp.check((select count(*) = 1 from public.buyout_proposals), 'account sees proposals');
select pg_temp.refused($$update public.buyout_proposals set status = 'accepted'$$, 'account cannot accept proposals');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.buyouts), 'creative does not see buyout fees');
select pg_temp.check((select count(*) = 0 from public.buyout_proposals), 'creative does not see proposals');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.buyouts), 'outsider sees no buyouts');
reset role;

-- AI layer: the producer's read, dismissals, call log ----------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
insert into public.job_state (job_id, health, summary, items, generated_by)
  values ('11111111-1111-1111-1111-111111111111', 'attention', 'Two bids in, one missing.', '[]', auth.uid());
select pg_temp.check((select count(*) = 1 from public.job_state), 'producer stores the read');
select pg_temp.refused($$insert into public.job_state (job_id, summary, generated_by) values ('11111111-1111-1111-1111-111111111111', 'x', '00000000-0000-0000-0000-0000000000c1')$$, 'the read cannot be stored in someone else''s name');
select pg_temp.refused($$update public.job_state set summary = repeat('x', 2000)$$, 'over-long summaries are refused');
insert into public.ai_dismissals (user_id, job_id, fingerprint) values (auth.uid(), '11111111-1111-1111-1111-111111111111', 'abc');
select pg_temp.check((select count(*) = 1 from public.ai_dismissals), 'producer dismisses a point');
insert into public.ai_calls (user_id, job_id, task, model, input_tokens, output_tokens, cost_usd) values (auth.uid(), '11111111-1111-1111-1111-111111111111', 'check', 'claude-opus-5-5', 100, 20, 0.01);
select pg_temp.refused($$insert into public.ai_calls (user_id, task, model) values ('00000000-0000-0000-0000-0000000000c1', 'ask', 'm')$$, 'AI calls cannot be logged in someone else''s name');
select pg_temp.refused($$update public.ai_calls set cost_usd = 0$$, 'the AI call log cannot be rewritten');
update public.profiles set ai_level = 'quiet' where id = auth.uid();
select pg_temp.check((select ai_level = 'quiet' from public.profiles where id = auth.uid()), 'people set their own noise level');
select pg_temp.refused($$update public.profiles set ai_level = 'loud' where id = auth.uid()$$, 'unknown noise levels are refused');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.job_state), 'account does not see the assistant''s read');
select pg_temp.refused($$insert into public.job_state (job_id, summary, generated_by) values ('11111111-1111-1111-1111-111111111111', 'x', auth.uid()) on conflict (job_id) do update set summary = 'x'$$, 'account cannot write the read');
select pg_temp.check((select count(*) = 0 from public.ai_dismissals), 'dismissals are private to each person');
select pg_temp.check((select count(*) = 0 from public.ai_calls), 'people do not see others'' AI calls');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.job_state), 'creative does not see the read');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.job_state), 'outsider sees no read');
select pg_temp.refused($$insert into public.ai_dismissals (user_id, job_id, fingerprint) values (auth.uid(), '11111111-1111-1111-1111-111111111111', 'x')$$, 'outsider cannot dismiss on a job they cannot see');
reset role;

-- Revenue: freelancers and bookings are for heads and admins only ------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
update public.jobs set client_price_net = 250000 where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select client_price_net = 250000 from public.jobs where id = '11111111-1111-1111-1111-111111111111'), 'producer sets the client price');
select pg_temp.refused($$insert into public.freelancers (name, buy_rate, sell_rate) values ('Fred', 700, 850)$$, 'producer cannot add freelancers');
select pg_temp.refused($$update public.agency_costs set kind = 'loud'$$, 'agency lines only take known kinds');
reset role;
update public.profiles set is_head = true where id = '00000000-0000-0000-0000-0000000000c1';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
insert into public.freelancers (name, buy_rate, sell_rate) values ('Fred', 700, 850);
insert into public.freelancer_bookings (freelancer_id, job_id, days_sold, buy_rate, sell_rate)
  select id, '11111111-1111-1111-1111-111111111111', 10, 700, 850 from public.freelancers where name = 'Fred';
select pg_temp.check((select count(*) = 1 from public.freelancer_bookings), 'head of production books a freelancer');
select pg_temp.refused($$update public.freelancer_bookings set job_id = '11111111-1111-1111-1111-111111111111'$$, 'a booking cannot move to another job');
reset role;
update public.profiles set is_head = false where id = '00000000-0000-0000-0000-0000000000c1';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.freelancers), 'producer does not see freelancer rates');
select pg_temp.check((select count(*) = 0 from public.freelancer_bookings), 'producer does not see bookings');
select pg_temp.check((select count(*) = 0 from public.audit_log where entity like 'freelancer%'), 'freelancer rates stay out of the job activity log');
reset role;

-- Briefs as uploaded files ------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
select pg_temp.refused($$insert into public.briefs (job_id, kind, body) values ('11111111-1111-1111-1111-111111111111', 'production_brief', '')$$, 'a brief needs text or a file');
insert into public.briefs (job_id, kind, body, file_id, body_source)
select '11111111-1111-1111-1111-111111111111', 'production_brief', '', id, null from public.job_files where job_id = '11111111-1111-1111-1111-111111111111' limit 1;
select pg_temp.check((select count(*) = 1 from public.briefs where kind = 'production_brief' and body = '' and file_id is not null), 'a brief version can be just the uploaded file');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select pg_temp.check(public.can_upload_kind('11111111-1111-1111-1111-111111111111', 'client_brief'), 'account may upload the client brief');
select pg_temp.check(not public.can_upload_kind('11111111-1111-1111-1111-111111111111', 'production_brief'), 'account may not upload the production brief');
reset role;

-- People directory and invites ------------------------------------------------------
select pg_temp.check((select count(*) >= 5 from public.people where user_id is not null), 'everyone who signed in is in the directory');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
insert into public.people (email, full_name, title, company) values ('New.Person@innocean.eu', 'Nina New', 'Executive Producer', 'North Films');
select pg_temp.check((select email = 'new.person@innocean.eu' and user_id is null and created_by = auth.uid() from public.people where full_name = 'Nina New'), 'producer saves a new person');
select pg_temp.refused($$update public.people set user_id = '00000000-0000-0000-0000-0000000000b1' where full_name = 'Nina New'$$, 'nobody links people to accounts by hand');
insert into public.job_invites (job_id, person_id, role)
select '11111111-1111-1111-1111-111111111111', id, 'creative' from public.people where email = 'new.person@innocean.eu';
select pg_temp.check((select count(*) = 1 from public.job_invites), 'producer invites someone who has not signed in');
select pg_temp.refused($$insert into public.job_invites (job_id, person_id, role)
  select '11111111-1111-1111-1111-111111111111', id, 'account' from public.people where email = 'creative@innocean.eu'$$, 'people who signed in are added directly, not invited');
select pg_temp.refused($$select public.admin_set_admin('00000000-0000-0000-0000-0000000000b1', true)$$, 'producer cannot make themselves admin');
select pg_temp.refused($$select * from public.admin_sign_in_list()$$, 'producer cannot read the sign-in list');
select pg_temp.refused($$select public.admin_allow('evil.com')$$, 'producer cannot widen sign-in');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select pg_temp.refused($$insert into public.people (email) values ('x@innocean.eu')$$, 'creative cannot add to the directory');
select pg_temp.check((select count(*) = 1 from public.job_invites), 'team sees pending invites');
reset role;

-- The invited person signs in for the first time and lands on the team.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a9', 'new.person@innocean.eu', '{}');
select pg_temp.check((select role = 'creative' from public.job_members where user_id = '00000000-0000-0000-0000-0000000000a9'), 'first sign-in turns the invite into a team place');
select pg_temp.check((select count(*) = 0 from public.job_invites), 'the invite is used up');
select pg_temp.check((select user_id = '00000000-0000-0000-0000-0000000000a9' and title = 'Executive Producer' from public.people where email = 'new.person@innocean.eu'), 'directory entry is linked and keeps its details');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_allow('Freelance@Example.org', 'Freelance PM');
select pg_temp.check((select count(*) = 1 from public.admin_sign_in_list() where value = 'freelance@example.org'), 'admin allows a single address');
select public.admin_allow('partner.de');
select pg_temp.check((select count(*) = 1 from public.admin_sign_in_list() where kind = 'domain' and value = 'partner.de'), 'admin allows a domain');
select public.admin_disallow('partner.de');
select pg_temp.check((select count(*) = 0 from public.admin_sign_in_list() where value = 'partner.de'), 'admin removes a domain');
select pg_temp.refused($$select public.admin_allow('not valid')$$, 'odd values are refused');
select public.admin_set_admin('00000000-0000-0000-0000-0000000000b1', true);
select pg_temp.check((select is_admin from public.profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'admin makes someone admin');
select public.admin_set_admin('00000000-0000-0000-0000-0000000000b1', false);
select pg_temp.refused($$select public.admin_set_admin('00000000-0000-0000-0000-0000000000a1', false)$$, 'the last admin stays');
select pg_temp.refused($$select public.admin_set_access('00000000-0000-0000-0000-0000000000a1', 'head')$$, 'the last admin stays admin');
select public.admin_set_access('00000000-0000-0000-0000-0000000000e1', 'head');
select pg_temp.check((select is_head and not is_admin from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'), 'admin makes someone Head of Production');
reset role;

-- Head of Production sees and runs every job, but not people or sign-in.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) > 0 from public.jobs), 'head sees every job');
select pg_temp.check(public.can_edit_job('11111111-1111-1111-1111-111111111111') and public.can_see_costs('11111111-1111-1111-1111-111111111111'), 'head can run any job and see its costs');
select pg_temp.refused($$select public.admin_set_access('00000000-0000-0000-0000-0000000000e1', 'admin')$$, 'head cannot make themselves admin');
select pg_temp.refused($$select * from public.admin_sign_in_list()$$, 'head cannot read the sign-in list');
select pg_temp.refused($$update public.profiles set is_head = false where id = auth.uid()$$, 'nobody sets their own level');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_set_access('00000000-0000-0000-0000-0000000000e1', 'regular');
reset role;

-- Outsider (allowed domain, not on the job) ------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.jobs), 'outsider sees no jobs');
select pg_temp.check((select count(*) = 0 from public.job_files), 'outsider sees no files');
select pg_temp.check((select count(*) = 0 from public.audit_log), 'outsider sees no audit trail');
select pg_temp.check((select count(*) = 0 from storage.objects), 'outsider sees no stored files');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('job-files', '11111111-1111-1111-1111-111111111111/evil.pdf')$$, 'outsider cannot store files in the job');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('job-files', 'not-a-uuid/evil.pdf')$$, 'odd storage paths are refused');
select pg_temp.refused($$insert into public.jobs (job_number, title, created_by) values ('KSKBPE26-999', 'Spoof', '00000000-0000-0000-0000-0000000000b1')$$, 'cannot create a job in someone else''s name');
reset role;

-- Creator removed from the team -------------------------------------------------
reset role;
insert into public.job_members (job_id, user_id, role) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a1', 'producer');
delete from public.job_members where job_id = '11111111-1111-1111-1111-111111111111' and user_id = '00000000-0000-0000-0000-0000000000b1';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
select pg_temp.check((select count(*) = 0 from public.jobs where id = '11111111-1111-1111-1111-111111111111'), 'creator removed from the team no longer sees the job');
reset role;

-- Admin (Head of Production) ----------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select pg_temp.check((select count(*) = 2 from public.jobs), 'admin sees every job');
select pg_temp.check((select count(*) >= 5 from public.audit_log where job_id = '11111111-1111-1111-1111-111111111111'), 'audit trail records job, team and files');
select pg_temp.check((select details ? 'status' and details -> 'status' ->> 'to' = 'bidding'
  from public.audit_log where entity = 'jobs' and action = 'update' limit 1), 'audit keeps only changed fields');
select pg_temp.check((select actor = '00000000-0000-0000-0000-0000000000b1' from public.audit_log where entity = 'jobs' and action = 'insert' and entity_id = '11111111-1111-1111-1111-111111111111'), 'audit records who did it');
delete from public.jobs where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) = 1 from public.jobs), 'admin can delete a job');
reset role;

select pg_temp.check((select count(*) > 0 from public.audit_log where entity = 'jobs' and action = 'delete'), 'deletion stays in the audit trail');

-- Direct function calls -----------------------------------------------------------
select pg_temp.check(not has_function_privilege('anon', 'public.can_read_job(uuid)', 'execute'), 'visitors cannot call access helpers');
select pg_temp.check(has_function_privilege('authenticated', 'public.can_read_job(uuid)', 'execute'), 'signed-in users can run access helpers for policies');
select pg_temp.check(not has_function_privilege('authenticated', 'public.email_is_allowed(text)', 'execute'), 'nobody can probe the allow list');
select pg_temp.check(not has_function_privilege('authenticated', 'public.write_audit()', 'execute'), 'nobody can call trigger functions directly');
select pg_temp.check(not has_function_privilege('anon', 'public.handle_new_user()', 'execute'), 'visitors cannot call the sign-up trigger');

\echo 'All access rule tests passed.'
