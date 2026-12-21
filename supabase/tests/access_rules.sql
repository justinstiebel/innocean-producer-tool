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

grant execute on function pg_temp.check(boolean, text) to authenticated;
grant execute on function pg_temp.refused(text, text) to authenticated;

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

insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
values ('11111111-1111-1111-1111-111111111111', 'bid', 'Bid A v1.pdf', '11111111-1111-1111-1111-111111111111/a.pdf', auth.uid());
select pg_temp.check((select count(*) = 1 from public.job_files), 'producer uploads a bid');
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
insert into public.job_files (job_id, kind, name, storage_path, uploaded_by)
values ('11111111-1111-1111-1111-111111111111', 'script', 'Script v2.pdf', '11111111-1111-1111-1111-111111111111/script.pdf', auth.uid());
select pg_temp.check((select count(*) = 2 from public.job_files), 'creative uploads a script');
select pg_temp.refused($$insert into public.job_files (job_id, kind, name, storage_path, uploaded_by) values ('11111111-1111-1111-1111-111111111111', 'bid', 'b', '11111111-1111-1111-1111-111111111111/b.pdf', auth.uid())$$, 'creative cannot upload a bid');
select pg_temp.refused($$delete from public.job_files$$, 'creative cannot delete files');
insert into storage.objects (bucket_id, name) values ('job-files', '11111111-1111-1111-1111-111111111111/script.pdf');
select pg_temp.check(true, 'creative can store a file in the job folder');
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
