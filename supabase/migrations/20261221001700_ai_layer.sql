-- The AI layer, first cut: a producer's read of each job (job_state), what a
-- person has dismissed, how loud they want it, and a log of every AI call.
-- The assistant only ever proposes: nothing here changes a job's records.

-- ---------------------------------------------------------------------------
-- Job state: one generated read per job, rebuilt on demand and daily
-- ---------------------------------------------------------------------------

create table public.job_state (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  health text not null default 'on_track' check (health in ('on_track', 'attention', 'stuck')),
  summary text not null check (length(summary) between 1 and 1500),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 40),
  generated_at timestamptz not null default now(),
  generated_by uuid default auth.uid() references public.profiles (id) on delete set null
);

alter table public.job_state enable row level security;

-- Production side only: the job's producers, Head of Production, admins.
create policy job_state_select on public.job_state
  for select to authenticated using (public.can_edit_job(job_id));
create policy job_state_insert on public.job_state
  for insert to authenticated with check (public.can_edit_job(job_id) and generated_by = auth.uid());
create policy job_state_update on public.job_state
  for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id) and generated_by = auth.uid());

revoke all on public.job_state from anon;
revoke insert, update, delete, truncate, references, trigger on public.job_state from authenticated;
grant select on public.job_state to authenticated;
grant insert (job_id, health, summary, items, generated_at, generated_by) on public.job_state to authenticated;
grant update (health, summary, items, generated_at, generated_by) on public.job_state to authenticated;

-- ---------------------------------------------------------------------------
-- Dismissed nudges: quiet until the issue itself changes (new fingerprint)
-- ---------------------------------------------------------------------------

create table public.ai_dismissals (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  fingerprint text not null check (length(fingerprint) between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (user_id, job_id, fingerprint)
);

alter table public.ai_dismissals enable row level security;

create policy ai_dismissals_own on public.ai_dismissals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_read_job(job_id));

revoke all on public.ai_dismissals from anon;
revoke update, truncate, references, trigger on public.ai_dismissals from authenticated;
grant select, insert, delete on public.ai_dismissals to authenticated;

-- ---------------------------------------------------------------------------
-- How loud the assistant is, per person
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column ai_level text not null default 'important' check (ai_level in ('all', 'important', 'quiet'));

grant update (ai_level) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Every AI call: who, which job, what for, tokens and cost. No prompts.
-- ---------------------------------------------------------------------------

create table public.ai_calls (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  job_id uuid references public.jobs (id) on delete set null,
  task text not null check (length(task) between 1 and 40),
  model text not null check (length(model) <= 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now()
);

create index ai_calls_job_idx on public.ai_calls (job_id, created_at);
create index ai_calls_time_idx on public.ai_calls (created_at);

alter table public.ai_calls enable row level security;

create policy ai_calls_insert on public.ai_calls
  for insert to authenticated with check (user_id = auth.uid() and (job_id is null or public.can_read_job(job_id)));
create policy ai_calls_select on public.ai_calls
  for select to authenticated using (user_id = auth.uid() or public.sees_all_jobs());

revoke all on public.ai_calls from anon;
revoke insert, update, delete, truncate, references, trigger on public.ai_calls from authenticated;
grant select on public.ai_calls to authenticated;
grant insert (user_id, job_id, task, model, input_tokens, output_tokens, cache_read_tokens, cost_usd) on public.ai_calls to authenticated;
