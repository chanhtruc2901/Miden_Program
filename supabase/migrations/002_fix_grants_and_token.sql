-- =============================================================================
-- MiTrack v9 — Patch 002: Grant table privileges for RLS anon/authenticated
-- + whitespace-safe token comparison.
--
-- Paste this into Supabase -> SQL Editor -> Run.
-- (Optional) Replace the token line below if you need to re-sync app_secrets
-- with your GitHub Secret `MITRACK_TOKEN`.
-- =============================================================================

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

grant usage on schema public to anon, authenticated;
grant execute on function public.verify_mitrack_token() to anon, authenticated;
grant execute on function public.mitrack_ping() to anon, authenticated;

grant select, insert, update, delete on table
  public.clients,
  public.program_sessions,
  public.strength_anchors,
  public.e1rm_history,
  public.nutrition_configs,
  public.nutrition_logs,
  public.custom_exercises
to anon, authenticated;

-- Nếu bạn chưa đổi mật khẩu trong private.app_secrets (hoặc muốn đảm bảo khớp
-- với GitHub Secret MITRACK_TOKEN), bỏ dấu "-- " ở 3 dòng dưới và thay token rồi Run:
-- insert into private.app_secrets (id, token, updated_at)
-- values (1, 'DAN_MITRACK_TOKEN_CUA_BAN_VAO_DAY', now())
-- on conflict (id) do update set token = excluded.token, updated_at = now();
