-- Lock down who may call the security definer functions directly.
--
-- By default Postgres lets everyone (PUBLIC) execute a new function, and
-- Supabase exposes public functions at /rest/v1/rpc. None of these are meant
-- to be called from outside:
--   * trigger functions only run from their triggers (firing a trigger does
--     not check EXECUTE), and
--   * email_is_allowed is only used inside handle_new_user.
-- The access helpers stay callable by signed-in users, because the row-level
-- security policies run them as the signed-in user. Anonymous visitors get
-- nothing.

revoke execute on function
  public.handle_new_user(),
  public.add_creator_as_producer(),
  public.keep_one_producer(),
  public.write_audit(),
  public.touch_updated_at(),
  public.email_is_allowed(text)
from public, anon, authenticated;

revoke execute on function
  public.is_admin(),
  public.job_role_of(uuid),
  public.can_read_job(uuid),
  public.can_edit_job(uuid),
  public.can_upload_kind(uuid, public.file_kind),
  public.job_id_from_path(text)
from public, anon;

grant execute on function
  public.is_admin(),
  public.job_role_of(uuid),
  public.can_read_job(uuid),
  public.can_edit_job(uuid),
  public.can_upload_kind(uuid, public.file_kind),
  public.job_id_from_path(text)
to authenticated;
