-- =============================================================================
-- MiTrack v9 — Initial PostgreSQL Schema, Token Gate & Row-Level Security (RLS)
-- Region recommended: ap-southeast-1 (Singapore)
--
-- IMPORTANT: Replace 'REPLACE_WITH_YOUR_SECRET_MITRACK_TOKEN' below with a strong
-- random secret (16+ characters) BEFORE executing in Supabase SQL Editor.
-- =============================================================================

create schema if not exists private;

create table if not exists private.app_secrets (
  id integer primary key check (id = 1),
  token text not null,
  updated_at timestamptz not null default now()
);

-- Seed or update your shared app access token (x-mitrack-token header)
insert into private.app_secrets (id, token)
values (1, 'REPLACE_WITH_YOUR_SECRET_MITRACK_TOKEN')
on conflict (id) do nothing;

-- Security definer helper: reads x-mitrack-token from PostgREST request headers
create or replace function public.verify_mitrack_token()
returns boolean
language plpgsql
stable
security definer
set search_path = public, private
as $$
declare
  req_headers jsonb;
  sent_token text;
  expected_token text;
begin
  begin
    req_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    return false;
  end;

  sent_token := trim(coalesce(req_headers->>'x-mitrack-token', ''));
  select trim(token) into expected_token from private.app_secrets where id = 1;

  if expected_token is null or expected_token = '' or expected_token = 'REPLACE_WITH_YOUR_SECRET_MITRACK_TOKEN' then
    return false;
  end if;

  return sent_token = expected_token;
end;
$$;

-- Ping RPC used by Settings "Save & Test" and GitHub Actions 4-day keep-alive cron
create or replace function public.mitrack_ping()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private
as $$
begin
  if not public.verify_mitrack_token() then
    raise exception 'Invalid MiTrack access token' using errcode = '42501';
  end if;
  return jsonb_build_object('ok', true, 'ts', now());
end;
$$;

revoke all on schema private from public, anon, authenticated;
grant execute on function public.verify_mitrack_token() to anon, authenticated;
grant execute on function public.mitrack_ping() to anon, authenticated;

-- 1. Clients
create table if not exists public.clients (
  id text primary key,
  name text not null,
  program_meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Program Sessions (1 row = 1 session; supports Smart Merge & soft-delete)
create table if not exists public.program_sessions (
  id text primary key, -- format: client_id::week_id::session_id
  client_id text not null default 'be-mi',
  week_id text not null,
  week_number integer not null default 1,
  week_label text not null default '',
  block_name text not null default 'Block 1',
  day_order integer not null default 1,
  day_short text not null default '',
  date_label text not null default '',
  title text not null default '',
  focus text not null default '',
  cardio text not null default '',
  cardio_done boolean not null default false,
  exercises_json jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists idx_program_sessions_client_week
  on public.program_sessions (client_id, week_number, day_order);

-- 3. Strength Anchors
create table if not exists public.strength_anchors (
  client_id text not null default 'be-mi',
  lift_key text not null,
  anchor_kg numeric not null default 0,
  latest_kg numeric not null default 0,
  peak_kg numeric not null default 0,
  tests_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (client_id, lift_key)
);

-- 4. Est. 1RM History (soft-delete flag for 2-way sync)
create table if not exists public.e1rm_history (
  client_id text not null default 'be-mi',
  entry_id text not null,
  lift_key text not null,
  recorded_date text not null default '',
  sort_key integer not null default 0,
  load_kg numeric not null default 0,
  reps integer not null default 0,
  rpe numeric not null default 8,
  e1rm_kg numeric not null default 0,
  source text not null default 'app',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (client_id, entry_id)
);
create index if not exists idx_e1rm_history_client_lift
  on public.e1rm_history (client_id, lift_key, sort_key);

-- 5. Nutrition Configs (Module 4)
create table if not exists public.nutrition_configs (
  client_id text primary key,
  config_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 6. Nutrition Logs (Module 5 daily check-ins)
create table if not exists public.nutrition_logs (
  client_id text not null default 'be-mi',
  log_date text not null, -- YYYY-MM-DD
  water_ml integer not null default 0,
  steps integer not null default 0,
  meals_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (client_id, log_date)
);

-- 7. Custom Exercises (synced across both devices with soft-delete)
create table if not exists public.custom_exercises (
  code text primary key,
  item_json jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Enable Row-Level Security on all 7 tables
alter table public.clients enable row level security;
alter table public.program_sessions enable row level security;
alter table public.strength_anchors enable row level security;
alter table public.e1rm_history enable row level security;
alter table public.nutrition_configs enable row level security;
alter table public.nutrition_logs enable row level security;
alter table public.custom_exercises enable row level security;

-- Drop existing policies safely so this script is idempotent
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'clients',
    'program_sessions',
    'strength_anchors',
    'e1rm_history',
    'nutrition_configs',
    'nutrition_logs',
    'custom_exercises'
  ]
  loop
    execute format('drop policy if exists mitrack_token_all on public.%I', tbl);
    execute format(
      'create policy mitrack_token_all on public.%I for all using (public.verify_mitrack_token()) with check (public.verify_mitrack_token())',
      tbl
    );
  end loop;
end $$;

-- Explicit PostgREST privileges (all access remains gated by RLS verify_mitrack_token())
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.clients,
  public.program_sessions,
  public.strength_anchors,
  public.e1rm_history,
  public.nutrition_configs,
  public.nutrition_logs,
  public.custom_exercises
to anon, authenticated;
