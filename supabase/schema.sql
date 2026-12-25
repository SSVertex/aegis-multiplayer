-- AEGIS Multiplayer & LAN Fan Mod — Supabase SQL Şeması & Güvenlik Kuralları
-- Bu dosyayı Supabase Dashboard -> SQL Editor içine yapıştırıp "Run" diyerek çalıştırın.
-- Amaç: Küresel benzersiz kullanıcı adı kilidi ve bağlantı kopunca otomatik temizleme (TTL).

create table if not exists public.active_players (
  client_id text primary key,
  username text not null,
  username_key text not null unique,
  mode text not null default 'online' check (mode in ('online', 'lan')),
  room_code text not null default 'AEGIS-LAN',
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_active_players_last_seen
  on public.active_players (last_seen);

create index if not exists idx_active_players_room
  on public.active_players (mode, room_code);

alter table public.active_players enable row level security;

-- Sadece aktif oyuncuları okumaya izin ver; doğrudan yazmayı kapat (RPC üzerinden atomik doğrulama).
drop policy if exists "aegis_read_active_players" on public.active_players;
create policy "aegis_read_active_players"
  on public.active_players
  for select
  to anon, authenticated
  using (last_seen > now() - interval '45 seconds');

-- Eski/hayalet (disconnect olmuş) kayıtları temizleyip benzersiz isim kilitleyen atomik RPC fonksiyonu.
create or replace function public.aegis_claim_username(
  p_client_id text,
  p_username text,
  p_mode text default 'online',
  p_room_code text default 'AEGIS-LAN'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := left(trim(regexp_replace(coalesce(p_username, ''), '\s+', ' ', 'g')), 18);
  v_key text := lower(v_clean);
  v_mode text := case when p_mode = 'lan' then 'lan' else 'online' end;
  v_room text := coalesce(nullif(upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9_-]', '', 'g')), ''), 'AEGIS-LAN');
begin
  if length(v_clean) < 2 or length(coalesce(p_client_id, '')) < 4 then
    return false;
  end if;

  -- 45 saniyeden uzun süredir sinyal göndermeyen eski oturumları temizle.
  delete from public.active_players
  where last_seen < now() - interval '45 seconds';

  -- Aynı kullanıcı adı başka bir aktif client tarafından alınmış mı kontrol et.
  if exists (
    select 1 from public.active_players
    where username_key = v_key
      and client_id <> p_client_id
  ) then
    return false;
  end if;

  -- Yeni kaydı ekle veya bu client'ın mevcut kaydını güncelle.
  insert into public.active_players (client_id, username, username_key, mode, room_code, last_seen)
  values (p_client_id, v_clean, v_key, v_mode, v_room, now())
  on conflict (client_id) do update
  set username = excluded.username,
      username_key = excluded.username_key,
      mode = excluded.mode,
      room_code = excluded.room_code,
      last_seen = now();

  return true;
exception
  when unique_violation then
    return false;
end;
$$;

-- Aktif oyuncunun canlılık sinyali (heartbeat).
create or replace function public.aegis_heartbeat_username(
  p_client_id text,
  p_room_code text default 'AEGIS-LAN'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room text := coalesce(nullif(upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9_-]', '', 'g')), ''), 'AEGIS-LAN');
begin
  update public.active_players
  set last_seen = now(),
      room_code = v_room
  where client_id = p_client_id;
end;
$$;

-- Oyuncu çıktığında veya sekme kapandığında ismi anında boşa düşür.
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
