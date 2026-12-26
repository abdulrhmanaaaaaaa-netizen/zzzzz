-- ZE Online — Supabase base schema
-- Run this entire file in Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Adventurer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.ze_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.player_profiles (user_id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(coalesce(new.email,'Adventurer'),'@',1))
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_ze on auth.users;
create trigger on_auth_user_created_ze
after insert on auth.users
for each row execute procedure public.ze_handle_new_user();

create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null default 'Adventurer',
  class_id text not null check (class_id in ('wizard','guardian','ninja','samurai')),
  level integer not null default 1 check (level between 1 and 120),
  xp integer not null default 0 check (xp >= 0),
  stat_points integer not null default 0 check (stat_points >= 0),
  health_stat integer not null default 0 check (health_stat >= 0),
  agility_stat integer not null default 0 check (agility_stat >= 0),
  power_stat integer not null default 0 check (power_stat >= 0),
  protection_stat integer not null default 0 check (protection_stat >= 0),
  ranking_points bigint not null default 0 check (ranking_points >= 0),
  boss_kills integer not null default 0 check (boss_kills >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Never trust the browser to choose initial progression values.
create or replace function public.ze_initialize_character()
returns trigger
language plpgsql
as $$
begin
  new.level := 1;
  new.xp := 0;
  new.stat_points := 0;
  new.health_stat := 0;
  new.agility_stat := 0;
  new.power_stat := 0;
  new.protection_stat := 0;
  new.ranking_points := 0;
  new.boss_kills := 0;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ze_character_initialize on public.characters;
create trigger ze_character_initialize
before insert on public.characters
for each row execute procedure public.ze_initialize_character();

-- A character's selected class is permanent. Cosmetics/equipment can change later.
create or replace function public.ze_prevent_class_change()
returns trigger
language plpgsql
as $$
begin
  if new.class_id <> old.class_id then
    raise exception 'A ZE character class cannot be changed after creation.';
  end if;
  if new.user_id <> old.user_id then
    raise exception 'Character ownership cannot be changed.';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists ze_character_identity_locked on public.characters;
create trigger ze_character_identity_locked
before update on public.characters
for each row execute procedure public.ze_prevent_class_change();


-- A deliberately small public projection for safe global rankings.
-- Private account IDs and character progression internals stay in `characters`.
create table if not exists public.leaderboard_entries (
  character_id uuid primary key references public.characters(id) on delete cascade,
  display_name text not null,
  class_id text not null check (class_id in ('wizard','guardian','ninja','samurai')),
  level integer not null default 1 check (level between 1 and 120),
  ranking_points bigint not null default 0 check (ranking_points >= 0),
  boss_kills integer not null default 0 check (boss_kills >= 0),
  updated_at timestamptz not null default now()
);

create or replace function public.ze_sync_leaderboard_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.leaderboard_entries (character_id, display_name, class_id, level, ranking_points, boss_kills, updated_at)
  values (new.id, new.display_name, new.class_id, new.level, new.ranking_points, new.boss_kills, now())
  on conflict (character_id) do update set
    display_name = excluded.display_name,
    class_id = excluded.class_id,
    level = excluded.level,
    ranking_points = excluded.ranking_points,
    boss_kills = excluded.boss_kills,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists ze_character_sync_leaderboard on public.characters;
create trigger ze_character_sync_leaderboard
after insert or update on public.characters
for each row execute procedure public.ze_sync_leaderboard_entry();

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  item_id text not null,
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  unique (character_id, item_id)
);

create table if not exists public.boss_records (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  boss_id text not null,
  season_id text,
  clear_time_ms integer,
  created_at timestamptz not null default now()
);

create table if not exists public.ranking_seasons (
  id text primary key,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default false,
  check (ends_at > starts_at)
);

create index if not exists characters_global_rank_idx on public.characters (ranking_points desc, level desc, xp desc);
create index if not exists characters_class_rank_idx on public.characters (class_id, ranking_points desc, level desc);
create index if not exists leaderboard_entries_rank_idx on public.leaderboard_entries (ranking_points desc, level desc);
create index if not exists leaderboard_entries_class_rank_idx on public.leaderboard_entries (class_id, ranking_points desc, level desc);
create index if not exists inventory_character_idx on public.inventory_items (character_id);
create index if not exists boss_records_character_idx on public.boss_records (character_id, created_at desc);

-- RLS: client users may create one character and read public leaderboard fields.
-- Game progression writes are performed by the trusted game server using service_role.
alter table public.player_profiles enable row level security;
alter table public.characters enable row level security;
alter table public.leaderboard_entries enable row level security;
alter table public.inventory_items enable row level security;
alter table public.boss_records enable row level security;
alter table public.ranking_seasons enable row level security;

drop policy if exists "profiles_read_own" on public.player_profiles;
create policy "profiles_read_own" on public.player_profiles for select to authenticated using (auth.uid() = user_id);
drop policy if exists "profiles_update_own" on public.player_profiles;
create policy "profiles_update_own" on public.player_profiles for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "characters_leaderboard_read" on public.characters;
drop policy if exists "characters_read_own" on public.characters;
create policy "characters_read_own" on public.characters for select to authenticated using (auth.uid() = user_id);
drop policy if exists "characters_create_own" on public.characters;
create policy "characters_create_own" on public.characters for insert to authenticated with check (auth.uid() = user_id);
-- No client UPDATE or DELETE policy: trusted server only.

drop policy if exists "leaderboard_read_authenticated" on public.leaderboard_entries;
create policy "leaderboard_read_authenticated" on public.leaderboard_entries for select to authenticated using (true);
-- No client write policy on leaderboard_entries: sync trigger/server only.

drop policy if exists "inventory_read_own" on public.inventory_items;
create policy "inventory_read_own" on public.inventory_items for select to authenticated
using (exists (select 1 from public.characters c where c.id = character_id and c.user_id = auth.uid()));

drop policy if exists "boss_records_read_own" on public.boss_records;
create policy "boss_records_read_own" on public.boss_records for select to authenticated
using (exists (select 1 from public.characters c where c.id = character_id and c.user_id = auth.uid()));

drop policy if exists "ranking_seasons_read" on public.ranking_seasons;
create policy "ranking_seasons_read" on public.ranking_seasons for select to authenticated using (true);

grant usage on schema public to authenticated;

revoke all on public.player_profiles from anon, authenticated;
revoke all on public.characters from anon, authenticated;
revoke all on public.leaderboard_entries from anon, authenticated;
revoke all on public.inventory_items from anon, authenticated;
revoke all on public.boss_records from anon, authenticated;
revoke all on public.ranking_seasons from anon, authenticated;

grant select, update on public.player_profiles to authenticated;
grant select, insert on public.characters to authenticated;
grant select on public.leaderboard_entries to authenticated;
grant select on public.inventory_items to authenticated;
grant select on public.boss_records to authenticated;
grant select on public.ranking_seasons to authenticated;

-- This view uses the caller's permissions and RLS on leaderboard_entries.
create or replace view public.global_leaderboard
with (security_invoker = true)
as
select character_id, display_name, class_id, level, ranking_points, boss_kills, updated_at
from public.leaderboard_entries;

revoke all on public.global_leaderboard from anon, authenticated;
grant select on public.global_leaderboard to authenticated;

-- Starter resource rows are created by the game server when a player earns a drop.
-- Never expose the Supabase service_role key in the browser.
