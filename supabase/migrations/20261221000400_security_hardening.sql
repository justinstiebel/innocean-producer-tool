-- Security hardening before launch.
-- 1. Only signed-in people may call the access helpers; nobody may ask
--    the database which addresses are allowed to sign in.
-- 2. Removing a job's creator from the team now really removes their access.
-- 3. Only the fields the app edits are writable; ids, timestamps and
--    "who did it" columns are set by the database.
-- 4. Accounts are passwordless (Microsoft or email link): password
--    sign-ins get no session, and email changes must stay allowed.
-- 5. A file row must point at a real stored object; its size and type are
--    taken from storage, not from what the browser says.
-- 6. The file bucket only accepts the document, image, audio and video
--    types producers work with.
-- 7. Length limits in the database, not only in the forms.

-- ---------------------------------------------------------------------------
-- 1. Function access
-- ---------------------------------------------------------------------------

-- Postgres lets everyone (including anon) run new functions by default.
revoke execute on function public.email_is_allowed(text) from public, anon, authenticated;

revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.job_role_of(uuid) from public, anon;
revoke execute on function public.can_read_job(uuid) from public, anon;
revoke execute on function public.can_edit_job(uuid) from public, anon;
revoke execute on function public.can_upload_kind(uuid, public.file_kind) from public, anon;
revoke execute on function public.job_id_from_path(text) from public, anon;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.job_role_of(uuid) to authenticated;
grant execute on function public.can_read_job(uuid) to authenticated;
grant execute on function public.can_edit_job(uuid) to authenticated;
grant execute on function public.can_upload_kind(uuid, public.file_kind) to authenticated;
grant execute on function public.job_id_from_path(text) to authenticated;

-- Trigger-only functions: never callable through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.add_creator_as_producer() from public, anon, authenticated;
revoke execute on function public.keep_one_producer() from public, anon, authenticated;
revoke execute on function public.write_audit() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Creator visibility
-- ---------------------------------------------------------------------------

-- The creator clause exists only so INSERT ... RETURNING can see a job
-- before its first producer row exists. Once the job has a team, access
-- comes from the team alone.
create or replace function public.job_has_members(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.job_members m where m.job_id = p_job_id);
$$;

revoke execute on function public.job_has_members(uuid) from public, anon;
grant execute on function public.job_has_members(uuid) to authenticated;

drop policy jobs_select on public.jobs;
create policy jobs_select on public.jobs
  for select to authenticated
  using (
    public.can_read_job(id)
    or (created_by = auth.uid() and not public.job_has_members(id))
  );

-- ---------------------------------------------------------------------------
-- 3. Column-level write rights
-- ---------------------------------------------------------------------------

revoke insert, update on public.jobs from authenticated;
grant insert (id, job_number, title, client, brand, campaign, status, bidding_mode,
              budget_target_net, currency, cost_approval, notes, created_by)
  on public.jobs to authenticated;
grant update (job_number, title, client, brand, campaign, status, bidding_mode,
              budget_target_net, currency, cost_approval, notes)
  on public.jobs to authenticated;

revoke insert, update on public.job_members from authenticated;
grant insert (job_id, user_id, role) on public.job_members to authenticated;
grant update (role) on public.job_members to authenticated;

-- added_by always records the real person.
create or replace function public.set_added_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.added_by := auth.uid();
  return new;
end;
$$;
revoke execute on function public.set_added_by() from public, anon, authenticated;

create trigger job_members_set_added_by
  before insert on public.job_members
  for each row
  when (pg_trigger_depth() = 0) -- the creator-as-producer trigger sets it itself
  execute function public.set_added_by();

revoke insert, update on public.job_files from authenticated;
grant insert (id, job_id, kind, name, storage_path, uploaded_by)
  on public.job_files to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Passwordless accounts, allowed addresses only
-- ---------------------------------------------------------------------------

-- Email changes must stay within the sign-in allowlist.
create or replace function public.guard_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email
     and (new.email is null or not public.email_is_allowed(new.email)) then
    raise exception 'This email address is not allowed to sign in.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_auth_user() from public, anon, authenticated;

create trigger guard_auth_user
  before update of email on auth.users
  for each row execute function public.guard_auth_user();

-- Supabase Auth hook (enable under Authentication > Hooks > Customize
-- access token): no session is ever issued for a password sign-in.
-- Without this, someone could register a password on a colleague's
-- allowed address before the colleague first signs in, and keep it.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if event ->> 'authentication_method' = 'password' then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 403,
        'message', 'Passwords are not used here. Sign in with Microsoft or an email link.'
      )
    );
  end if;
  return event;
end;
$$;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- Keep the profile email in step with a confirmed email change.
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;
revoke execute on function public.sync_profile_email() from public, anon, authenticated;

create trigger sync_profile_email
  after update of email on auth.users
  for each row
  when (new.email is distinct from old.email)
  execute function public.sync_profile_email();

-- ---------------------------------------------------------------------------
-- 5. File rows describe real stored objects
-- ---------------------------------------------------------------------------

create or replace function public.job_file_from_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb;
begin
  select o.metadata into v_meta
  from storage.objects o
  where o.bucket_id = 'job-files' and o.name = new.storage_path;

  if not found then
    raise exception 'The uploaded file was not found.' using errcode = '23503';
  end if;

  new.size_bytes := nullif(v_meta ->> 'size', '')::bigint;
  new.mime_type := nullif(v_meta ->> 'mimetype', '');
  new.created_at := now();
  return new;
end;
$$;
revoke execute on function public.job_file_from_storage() from public, anon, authenticated;

create trigger job_files_from_storage
  before insert on public.job_files
  for each row execute function public.job_file_from_storage();

-- ---------------------------------------------------------------------------
-- 6. Allowed file types (keep in step with FILE_TYPES in src/lib/domain.ts)
-- ---------------------------------------------------------------------------

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'video/mp4',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'application/zip'
]
where id = 'job-files';

-- ---------------------------------------------------------------------------
-- 7. Length limits (the forms allow the same)
-- ---------------------------------------------------------------------------

alter table public.jobs
  add constraint jobs_title_len check (length(title) <= 200),
  add constraint jobs_job_number_len check (job_number is null or length(job_number) <= 60),
  add constraint jobs_client_len check (client is null or length(client) <= 120),
  add constraint jobs_brand_len check (brand is null or length(brand) <= 120),
  add constraint jobs_campaign_len check (campaign is null or length(campaign) <= 120),
  add constraint jobs_notes_len check (notes is null or length(notes) <= 4000),
  add constraint jobs_budget_max check (budget_target_net is null or budget_target_net < 1000000000);

alter table public.job_files
  add constraint job_files_name_len check (length(name) <= 255),
  add constraint job_files_path_len check (length(storage_path) <= 400);

alter table public.profiles
  add constraint profiles_full_name_len check (full_name is null or length(full_name) <= 200);
