-- AEGIS Online Multiplayer — Supabase SQL Schema & Security Rules
-- Paste into Supabase Dashboard -> SQL Editor and click "Run".
-- Provides atomic global unique username locking with automatic stale-session cleanup (TTL).

create table if not exists public.active_players (
  client_id text primary key,
  username text not null,
  username_key text not null unique,
  mode text not null default 'online',
  room_code text not null default 'ONLINE',
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_active_players_last_seen
  on public.active_players (last_seen);

alter table public.active_players enable row level security;

-- Read-only policy for active players; direct writes are blocked in favor of atomic RPC calls.
drop policy if exists "aegis_read_active_players" on public.active_players;
create policy "aegis_read_active_players"
  on public.active_players
  for select
  to anon, authenticated
  using (last_seen > now() - interval '45 seconds');

-- Atomic RPC: purge stale disconnected sessions and claim a unique username.
create or replace function public.aegis_claim_username(
  p_client_id text,
  p_username text,
  p_mode text default 'online',
  p_room_code text default 'ONLINE'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := left(trim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g')), 18);
  v_key text := lower(v_clean);
begin
  if length(v_clean) < 2 or length(coalesce(p_client_id, '')) < 4 then
    return false;
  end if;

  delete from public.active_players
  where last_seen < now() - interval '45 seconds';

  if exists (
    select 1 from public.active_players
    where username_key = v_key
      and client_id <> p_client_id
  ) then
    return false;
  end if;

  insert into public.active_players (client_id, username, username_key, mode, room_code, last_seen)
  values (p_client_id, v_clean, v_key, 'online', 'ONLINE', now())
  on conflict (client_id) do update
  set username = excluded.username,
      username_key = excluded.username_key,
      mode = 'online',
      room_code = 'ONLINE',
      last_seen = now();

  return true;
exception
  when unique_violation then
    return false;
end;
$$;

-- Heartbeat RPC to keep active usernames reserved while connected.
create or replace function public.aegis_heartbeat_username(
  p_client_id text,
  p_room_code text default 'ONLINE'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.active_players
  set last_seen = now()
  where client_id = p_client_id;
end;
$$;

-- Release username immediately on sign-out or tab close.
create or replace function public.aegis_release_username(
  p_client_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.active_players
  where client_id = p_client_id;
end;
$$;

revoke all on function public.aegis_claim_username(text, text, text, text) from public;
revoke all on function public.aegis_heartbeat_username(text, text) from public;
revoke all on function public.aegis_release_username(text) from public;

grant execute on function public.aegis_claim_username(text, text, text, text) to anon, authenticated;
grant execute on function public.aegis_heartbeat_username(text, text) to anon, authenticated;
grant execute on function public.aegis_release_username(text) to anon, authenticated;
