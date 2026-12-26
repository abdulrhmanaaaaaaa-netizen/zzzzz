-- ZE Online full Supabase setup. Run once in Supabase SQL Editor.
-- Includes migrations 001 and 002 in order.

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


-- ===== MIGRATION 002 =====

-- ZE Online 1.1: developer access, broadcast notifications, world content and player services.
-- Run AFTER 001_ze_core.sql in Supabase SQL Editor. Re-runnable migration.
create extension if not exists pgcrypto;

-- Developer allowlist is private and can only be changed by a database owner.
create table if not exists public.developer_allowlist (
  email text primary key check (email = lower(btrim(email))),
  created_at timestamptz not null default now()
);
insert into public.developer_allowlist(email) values
  ('haider@gmail.com'), ('omar@gmail.com'), ('huang@gmail.com')
on conflict (email) do nothing;

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'player' check (role in ('player','developer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.ze_assign_user_role()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare assigned_role text := 'player';
begin
  if new.email is not null and exists (select 1 from public.developer_allowlist d where d.email = lower(btrim(new.email))) then
    assigned_role := 'developer';
  end if;
  insert into public.user_roles(user_id, role) values(new.id, assigned_role)
  on conflict(user_id) do update set role = excluded.role, updated_at = now();
  return new;
end; $$;
drop trigger if exists ze_assign_role_after_signup on auth.users;
create trigger ze_assign_role_after_signup after insert on auth.users
for each row execute procedure public.ze_assign_user_role();

-- Backfill the three allowlisted accounts if they were created before this migration.
insert into public.user_roles(user_id, role)
select u.id, case when d.email is not null then 'developer' else 'player' end
from auth.users u left join public.developer_allowlist d on d.email = lower(btrim(u.email))
on conflict(user_id) do update set role = excluded.role, updated_at = now();

create table if not exists public.item_catalog (
  item_id text primary key,
  name text not null,
  name_ar text not null,
  category text not null check (category in ('weapon','armor','outfit','accessory','potion','material')),
  rarity text not null,
  level_required integer not null default 1 check (level_required between 1 and 120),
  vendor_price bigint not null default 0 check (vendor_price >= 0),
  stats jsonb not null default '{}'::jsonb,
  description text not null default '',
  created_at timestamptz not null default now()
);

insert into public.item_catalog(item_id,name,name_ar,category,rarity,level_required,vendor_price,stats,description) values
('slime_gel', 'Slime Gel', 'جل السلايم', 'material', 'Common', 1, 8, '{}'::jsonb, 'مادة تجمع من السهول الخضراء وتستخدم في الصناعة والتجارة.'),
('green_herb', 'Green Herb', 'العشبة الخضراء', 'material', 'Common', 21, 20, '{}'::jsonb, 'مادة تجمع من السهول الخضراء وتستخدم في الصناعة والتجارة.'),
('iron_ore', 'Iron Ore', 'خام الحديد', 'material', 'Common', 41, 32, '{}'::jsonb, 'مادة تجمع من السهول الخضراء وتستخدم في الصناعة والتجارة.'),
('whisper_bark', 'Whisper Bark', 'لحاء الهمس', 'material', 'Uncommon', 61, 44, '{}'::jsonb, 'مادة تجمع من السهول الخضراء وتستخدم في الصناعة والتجارة.'),
('venom_crystal', 'Venom Crystal', 'كريستال السم', 'material', 'Uncommon', 81, 56, '{}'::jsonb, 'مادة تجمع من غابة الهمس وتستخدم في الصناعة والتجارة.'),
('ancient_seed', 'Ancient Seed', 'بذرة عتيقة', 'material', 'Uncommon', 101, 68, '{}'::jsonb, 'مادة تجمع من غابة الهمس وتستخدم في الصناعة والتجارة.'),
('ember_stone', 'Ember Stone', 'حجر الجمر', 'material', 'Uncommon', 1, 8, '{}'::jsonb, 'مادة تجمع من غابة الهمس وتستخدم في الصناعة والتجارة.'),
('fire_crystal', 'Fire Crystal', 'كريستال النار', 'material', 'Uncommon', 21, 20, '{}'::jsonb, 'مادة تجمع من غابة الهمس وتستخدم في الصناعة والتجارة.'),
('magma_core', 'Magma Core', 'نواة الصهارة', 'material', 'Uncommon', 41, 32, '{}'::jsonb, 'مادة تجمع من قمم الجمر وتستخدم في الصناعة والتجارة.'),
('frost_shard', 'Frost Shard', 'شظية الصقيع', 'material', 'Rare', 61, 44, '{}'::jsonb, 'مادة تجمع من قمم الجمر وتستخدم في الصناعة والتجارة.'),
('glacier_ore', 'Glacier Ore', 'خام الجليد', 'material', 'Rare', 81, 56, '{}'::jsonb, 'مادة تجمع من قمم الجمر وتستخدم في الصناعة والتجارة.'),
('snow_essence', 'Snow Essence', 'جوهر الثلج', 'material', 'Rare', 101, 68, '{}'::jsonb, 'مادة تجمع من قمم الجمر وتستخدم في الصناعة والتجارة.'),
('shadow_moss', 'Shadow Moss', 'طحلب الظل', 'material', 'Rare', 1, 8, '{}'::jsonb, 'مادة تجمع من وادي الصقيع وتستخدم في الصناعة والتجارة.'),
('dark_core', 'Dark Core', 'النواة المظلمة', 'material', 'Rare', 21, 20, '{}'::jsonb, 'مادة تجمع من وادي الصقيع وتستخدم في الصناعة والتجارة.'),
('mire_pearl', 'Mire Pearl', 'لؤلؤة المستنقع', 'material', 'Rare', 41, 32, '{}'::jsonb, 'مادة تجمع من وادي الصقيع وتستخدم في الصناعة والتجارة.'),
('sky_feather', 'Sky Feather', 'ريشة سماوية', 'material', 'Epic', 61, 44, '{}'::jsonb, 'مادة تجمع من وادي الصقيع وتستخدم في الصناعة والتجارة.'),
('aether_crystal', 'Aether Crystal', 'كريستال الأثير', 'material', 'Epic', 81, 56, '{}'::jsonb, 'مادة تجمع من مستنقع الغسق وتستخدم في الصناعة والتجارة.'),
('star_fragment', 'Star Fragment', 'شظية نجم', 'material', 'Epic', 101, 68, '{}'::jsonb, 'مادة تجمع من مستنقع الغسق وتستخدم في الصناعة والتجارة.'),
('beast_hide', 'Beast Hide', 'جلد الوحش', 'material', 'Common', 1, 8, '{}'::jsonb, 'مادة تجمع من مستنقع الغسق وتستخدم في الصناعة والتجارة.'),
('hardwood', 'Hardwood', 'خشب صلب', 'material', 'Common', 21, 20, '{}'::jsonb, 'مادة تجمع من مستنقع الغسق وتستخدم في الصناعة والتجارة.'),
('mana_dust', 'Mana Dust', 'غبار المانا', 'material', 'Common', 41, 32, '{}'::jsonb, 'مادة تجمع من الجزر السماوية وتستخدم في الصناعة والتجارة.'),
('moonstone', 'Moonstone', 'حجر القمر', 'material', 'Common', 61, 44, '{}'::jsonb, 'مادة تجمع من الجزر السماوية وتستخدم في الصناعة والتجارة.'),
('rune_fragment', 'Rune Fragment', 'جزء رون', 'material', 'Common', 81, 56, '{}'::jsonb, 'مادة تجمع من الجزر السماوية وتستخدم في الصناعة والتجارة.'),
('ancient_coin', 'Ancient Coin', 'عملة أثرية', 'material', 'Common', 101, 68, '{}'::jsonb, 'مادة تجمع من الجزر السماوية وتستخدم في الصناعة والتجارة.'),
('weapon_wizard_1', 'Apprentice Arcane Staff', 'Arcane Staff المبتدئ', 'weapon', 'Common', 1, 80, '{"power":12,"agility":0,"protection":0}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة السهول الخضراء.'),
('weapon_guardian_1', 'Apprentice Aegis Sword', 'Aegis Sword المبتدئ', 'weapon', 'Common', 1, 80, '{"power":10,"agility":0,"protection":7}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة السهول الخضراء.'),
('weapon_ninja_1', 'Apprentice Silent Daggers', 'Silent Daggers المبتدئ', 'weapon', 'Common', 1, 80, '{"power":11,"agility":7,"protection":0}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة السهول الخضراء.'),
('weapon_samurai_1', 'Apprentice Wayfarer Katana', 'Wayfarer Katana المبتدئ', 'weapon', 'Common', 1, 80, '{"power":13,"agility":3,"protection":0}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة السهول الخضراء.'),
('weapon_wizard_2', 'Veteran Arcane Staff', 'Arcane Staff المخضرم', 'weapon', 'Uncommon', 21, 220, '{"power":24,"agility":4,"protection":3}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة غابة الهمس.'),
('weapon_guardian_2', 'Veteran Aegis Sword', 'Aegis Sword المخضرم', 'weapon', 'Uncommon', 21, 220, '{"power":22,"agility":4,"protection":10}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة غابة الهمس.'),
('weapon_ninja_2', 'Veteran Silent Daggers', 'Silent Daggers المخضرم', 'weapon', 'Uncommon', 21, 220, '{"power":23,"agility":11,"protection":3}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة غابة الهمس.'),
('weapon_samurai_2', 'Veteran Wayfarer Katana', 'Wayfarer Katana المخضرم', 'weapon', 'Uncommon', 21, 220, '{"power":25,"agility":7,"protection":3}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة غابة الهمس.'),
('weapon_wizard_3', 'Emberforged Arcane Staff', 'Arcane Staff المصهور', 'weapon', 'Rare', 41, 360, '{"power":36,"agility":8,"protection":6}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة قمم الجمر.'),
('weapon_guardian_3', 'Emberforged Aegis Sword', 'Aegis Sword المصهور', 'weapon', 'Rare', 41, 360, '{"power":34,"agility":8,"protection":13}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة قمم الجمر.'),
('weapon_ninja_3', 'Emberforged Silent Daggers', 'Silent Daggers المصهور', 'weapon', 'Rare', 41, 360, '{"power":35,"agility":15,"protection":6}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة قمم الجمر.'),
('weapon_samurai_3', 'Emberforged Wayfarer Katana', 'Wayfarer Katana المصهور', 'weapon', 'Rare', 41, 360, '{"power":37,"agility":11,"protection":6}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة قمم الجمر.'),
('weapon_wizard_4', 'Glacial Arcane Staff', 'Arcane Staff الجليدي', 'weapon', 'Epic', 61, 500, '{"power":48,"agility":12,"protection":9}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة وادي الصقيع.'),
('weapon_guardian_4', 'Glacial Aegis Sword', 'Aegis Sword الجليدي', 'weapon', 'Epic', 61, 500, '{"power":46,"agility":12,"protection":16}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة وادي الصقيع.'),
('weapon_ninja_4', 'Glacial Silent Daggers', 'Silent Daggers الجليدي', 'weapon', 'Epic', 61, 500, '{"power":47,"agility":19,"protection":9}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة وادي الصقيع.'),
('weapon_samurai_4', 'Glacial Wayfarer Katana', 'Wayfarer Katana الجليدي', 'weapon', 'Epic', 61, 500, '{"power":49,"agility":15,"protection":9}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة وادي الصقيع.'),
('weapon_wizard_5', 'Duskbound Arcane Staff', 'Arcane Staff رباط الغسق', 'weapon', 'Legendary', 81, 640, '{"power":60,"agility":16,"protection":12}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة مستنقع الغسق.'),
('weapon_guardian_5', 'Duskbound Aegis Sword', 'Aegis Sword رباط الغسق', 'weapon', 'Legendary', 81, 640, '{"power":58,"agility":16,"protection":19}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة مستنقع الغسق.'),
('weapon_ninja_5', 'Duskbound Silent Daggers', 'Silent Daggers رباط الغسق', 'weapon', 'Legendary', 81, 640, '{"power":59,"agility":23,"protection":12}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة مستنقع الغسق.'),
('weapon_samurai_5', 'Duskbound Wayfarer Katana', 'Wayfarer Katana رباط الغسق', 'weapon', 'Legendary', 81, 640, '{"power":61,"agility":19,"protection":12}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة مستنقع الغسق.'),
('weapon_wizard_6', 'Astral Arcane Staff', 'Arcane Staff النجمي', 'weapon', 'Mythic', 101, 780, '{"power":72,"agility":20,"protection":15}'::jsonb, 'سلاح خاص بفئة الساحر، مناسب للمنطقة الجزر السماوية.'),
('weapon_guardian_6', 'Astral Aegis Sword', 'Aegis Sword النجمي', 'weapon', 'Mythic', 101, 780, '{"power":70,"agility":20,"protection":22}'::jsonb, 'سلاح خاص بفئة الحارس، مناسب للمنطقة الجزر السماوية.'),
('weapon_ninja_6', 'Astral Silent Daggers', 'Silent Daggers النجمي', 'weapon', 'Mythic', 101, 780, '{"power":71,"agility":27,"protection":15}'::jsonb, 'سلاح خاص بفئة النينجا، مناسب للمنطقة الجزر السماوية.'),
('weapon_samurai_6', 'Astral Wayfarer Katana', 'Wayfarer Katana النجمي', 'weapon', 'Mythic', 101, 780, '{"power":73,"agility":23,"protection":15}'::jsonb, 'سلاح خاص بفئة الساموراي، مناسب للمنطقة الجزر السماوية.'),
('armor_helmet_1', 'Apprentice Helm', 'خوذة المبتدئ', 'armor', 'Common', 1, 55, '{"protection":2,"health":10}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المبتدئ.'),
('armor_chest_1', 'Apprentice Chestguard', 'درع المبتدئ', 'armor', 'Common', 1, 55, '{"protection":6,"health":10}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المبتدئ.'),
('armor_gloves_1', 'Apprentice Gloves', 'قفازات المبتدئ', 'armor', 'Common', 1, 55, '{"protection":2,"health":10}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المبتدئ.'),
('armor_boots_1', 'Apprentice Boots', 'أحذية المبتدئ', 'armor', 'Common', 1, 55, '{"protection":3,"health":10}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المبتدئ.'),
('armor_helmet_2', 'Veteran Helm', 'خوذة المخضرم', 'armor', 'Uncommon', 21, 165, '{"protection":9,"health":30}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المخضرم.'),
('armor_chest_2', 'Veteran Chestguard', 'درع المخضرم', 'armor', 'Uncommon', 21, 165, '{"protection":13,"health":30}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المخضرم.'),
('armor_gloves_2', 'Veteran Gloves', 'قفازات المخضرم', 'armor', 'Uncommon', 21, 165, '{"protection":9,"health":30}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المخضرم.'),
('armor_boots_2', 'Veteran Boots', 'أحذية المخضرم', 'armor', 'Uncommon', 21, 165, '{"protection":10,"health":30}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المخضرم.'),
('armor_helmet_3', 'Emberforged Helm', 'خوذة المصهور', 'armor', 'Rare', 41, 275, '{"protection":16,"health":50}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المصهور.'),
('armor_chest_3', 'Emberforged Chestguard', 'درع المصهور', 'armor', 'Rare', 41, 275, '{"protection":20,"health":50}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المصهور.'),
('armor_gloves_3', 'Emberforged Gloves', 'قفازات المصهور', 'armor', 'Rare', 41, 275, '{"protection":16,"health":50}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المصهور.'),
('armor_boots_3', 'Emberforged Boots', 'أحذية المصهور', 'armor', 'Rare', 41, 275, '{"protection":17,"health":50}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة المصهور.'),
('armor_helmet_4', 'Glacial Helm', 'خوذة الجليدي', 'armor', 'Epic', 61, 385, '{"protection":23,"health":70}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة الجليدي.'),
('armor_chest_4', 'Glacial Chestguard', 'درع الجليدي', 'armor', 'Epic', 61, 385, '{"protection":27,"health":70}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة الجليدي.'),
('armor_gloves_4', 'Glacial Gloves', 'قفازات الجليدي', 'armor', 'Epic', 61, 385, '{"protection":23,"health":70}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة الجليدي.'),
('armor_boots_4', 'Glacial Boots', 'أحذية الجليدي', 'armor', 'Epic', 61, 385, '{"protection":24,"health":70}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة الجليدي.'),
('armor_helmet_5', 'Duskbound Helm', 'خوذة رباط الغسق', 'armor', 'Legendary', 81, 495, '{"protection":30,"health":90}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة رباط الغسق.'),
('armor_chest_5', 'Duskbound Chestguard', 'درع رباط الغسق', 'armor', 'Legendary', 81, 495, '{"protection":34,"health":90}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة رباط الغسق.'),
('armor_gloves_5', 'Duskbound Gloves', 'قفازات رباط الغسق', 'armor', 'Legendary', 81, 495, '{"protection":30,"health":90}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة رباط الغسق.'),
('armor_boots_5', 'Duskbound Boots', 'أحذية رباط الغسق', 'armor', 'Legendary', 81, 495, '{"protection":31,"health":90}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة رباط الغسق.'),
('armor_helmet_6', 'Astral Helm', 'خوذة النجمي', 'armor', 'Mythic', 101, 605, '{"protection":37,"health":110}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة النجمي.'),
('armor_chest_6', 'Astral Chestguard', 'درع النجمي', 'armor', 'Mythic', 101, 605, '{"protection":41,"health":110}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة النجمي.'),
('armor_gloves_6', 'Astral Gloves', 'قفازات النجمي', 'armor', 'Mythic', 101, 605, '{"protection":37,"health":110}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة النجمي.'),
('armor_boots_6', 'Astral Boots', 'أحذية النجمي', 'armor', 'Mythic', 101, 605, '{"protection":38,"health":110}'::jsonb, 'قطعة درع قابلة للتجهيز من مجموعة النجمي.'),
('outfit_1', 'Royal Explorer', 'زي المستكشف الملكي', 'outfit', 'Common', 1, 100, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_2', 'Forest Warden', 'زي حارس الغابة', 'outfit', 'Uncommon', 16, 250, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_3', 'Ember Knight', 'زي فارس الجمر', 'outfit', 'Rare', 31, 400, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_4', 'Frost Nomad', 'زي رحالة الصقيع', 'outfit', 'Epic', 46, 550, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_5', 'Dusk Ranger', 'زي حارس الغسق', 'outfit', 'Legendary', 61, 700, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_6', 'Sky Herald', 'زي رسول السماء', 'outfit', 'Mythic', 76, 850, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_7', 'Founder Regalia', 'زي المؤسس', 'outfit', 'Mythic', 91, 1000, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('outfit_8', 'Starlight Traveler', 'زي ضوء النجوم', 'outfit', 'Uncommon', 106, 1150, '{}'::jsonb, 'زي تجميلي لا يغيّر توازن القتال.'),
('ring_health', 'Ring of Vitality', 'خاتم الحيوية', 'accessory', 'Common', 1, 120, '{"health":35}'::jsonb, 'خاتم الحيوية من محتويات عالم ZE.'),
('ring_power', 'Ring of Might', 'خاتم القوة', 'accessory', 'Common', 9, 185, '{"power":9}'::jsonb, 'خاتم القوة من محتويات عالم ZE.'),
('ring_agility', 'Ring of Swift Wind', 'خاتم الريح', 'accessory', 'Uncommon', 17, 250, '{"agility":9}'::jsonb, 'خاتم الريح من محتويات عالم ZE.'),
('amulet_guard', 'Guardian Amulet', 'قلادة الحارس', 'accessory', 'Uncommon', 25, 315, '{"protection":12}'::jsonb, 'قلادة الحارس من محتويات عالم ZE.'),
('moon_charm', 'Moon Charm', 'تعويذة القمر', 'accessory', 'Rare', 33, 380, '{"health":18,"agility":4}'::jsonb, 'تعويذة القمر من محتويات عالم ZE.'),
('rune_pendant', 'Rune Pendant', 'قلادة الرون', 'accessory', 'Rare', 41, 445, '{"power":7,"protection":5}'::jsonb, 'قلادة الرون من محتويات عالم ZE.'),
('sky_medallion', 'Sky Medallion', 'وسام السماء', 'accessory', 'Epic', 49, 510, '{"health":30,"agility":8}'::jsonb, 'وسام السماء من محتويات عالم ZE.'),
('astral_seal', 'Astral Seal', 'ختم نجمي', 'accessory', 'Epic', 57, 575, '{"power":14,"protection":10}'::jsonb, 'ختم نجمي من محتويات عالم ZE.'),
('forest_token', 'Forest Token', 'رمز الغابة', 'accessory', 'Legendary', 65, 640, '{"health":12}'::jsonb, 'رمز الغابة من محتويات عالم ZE.'),
('ember_badge', 'Ember Badge', 'شارة الجمر', 'accessory', 'Legendary', 73, 705, '{"power":8}'::jsonb, 'شارة الجمر من محتويات عالم ZE.'),
('frost_brooch', 'Frost Brooch', 'دبوس الصقيع', 'accessory', 'Mythic', 81, 770, '{"protection":8}'::jsonb, 'دبوس الصقيع من محتويات عالم ZE.'),
('dusk_eye', 'Eye of Dusk', 'عين الغسق', 'accessory', 'Mythic', 89, 835, '{"agility":7}'::jsonb, 'عين الغسق من محتويات عالم ZE.'),
('health_potion_s', 'Small Health Potion', 'جرعة صحة صغيرة', 'potion', 'Uncommon', 1, 35, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('health_potion_m', 'Health Potion', 'جرعة صحة', 'potion', 'Uncommon', 1, 70, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('health_potion_l', 'Greater Health Potion', 'جرعة صحة كبرى', 'potion', 'Uncommon', 1, 130, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('mana_potion_s', 'Small Mana Potion', 'جرعة مانا صغيرة', 'potion', 'Uncommon', 1, 25, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('mana_potion_m', 'Mana Potion', 'جرعة مانا', 'potion', 'Uncommon', 1, 55, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('defense_tonic', 'Defense Tonic', 'مقوي الحماية', 'potion', 'Uncommon', 1, 90, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('swift_elixir', 'Swift Elixir', 'إكسير السرعة', 'potion', 'Uncommon', 1, 90, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('resistance_draught', 'Resistance Draught', 'جرعة المقاومة', 'potion', 'Uncommon', 1, 110, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('revive_token', 'Revival Token', 'رمز الإحياء', 'potion', 'Epic', 1, 250, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.'),
('boss_elixir', 'Boss Elixir', 'إكسير الزعماء', 'potion', 'Epic', 1, 300, '{"consumable":true}'::jsonb, 'عنصر استهلاكي يستخدم أثناء المغامرة.')
on conflict(item_id) do update set name=excluded.name,name_ar=excluded.name_ar,category=excluded.category,rarity=excluded.rarity,level_required=excluded.level_required,vendor_price=excluded.vendor_price,stats=excluded.stats,description=excluded.description;


create table if not exists public.game_wallets (
  character_id uuid primary key references public.characters(id) on delete cascade,
  gold bigint not null default 150 check (gold >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.character_equipment (
  character_id uuid not null references public.characters(id) on delete cascade,
  slot text not null check (slot in ('weapon','helmet','chest','gloves','boots','accessory','outfit')),
  item_id text not null references public.item_catalog(item_id),
  updated_at timestamptz not null default now(),
  primary key(character_id, slot)
);

create table if not exists public.quests (
  quest_id text primary key,
  title text not null,
  title_ar text not null,
  region_id text not null,
  min_level integer not null default 1,
  objective text not null,
  objective_target integer not null default 1,
  reward_xp integer not null default 0,
  reward_gold integer not null default 0
);

insert into public.quests(quest_id,title,title_ar,region_id,min_level,objective,objective_target,reward_xp,reward_gold) values
('meadowvale_hunt', 'Meadowvale Hunter', 'صياد السهول الخضراء', 'meadowvale', 1, 'اهزم وحوش المنطقة', 8, 120, 80),
('meadowvale_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'meadowvale', 1, 'اجمع موارد المنطقة', 5, 90, 100),
('meadowvale_boss', 'The Regional Guardian', 'حارس السهول الخضراء', 'meadowvale', 50, 'شارك في تحدي الزعيم', 1, 500, 500),
('whisperwood_hunt', 'Whisperwood Hunter', 'صياد غابة الهمس', 'whisperwood', 21, 'اهزم وحوش المنطقة', 8, 300, 180),
('whisperwood_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'whisperwood', 21, 'اجمع موارد المنطقة', 5, 240, 210),
('whisperwood_boss', 'The Regional Guardian', 'حارس غابة الهمس', 'whisperwood', 50, 'شارك في تحدي الزعيم', 1, 750, 650),
('embercrest_hunt', 'Embercrest Hunter', 'صياد قمم الجمر', 'embercrest', 41, 'اهزم وحوش المنطقة', 8, 480, 280),
('embercrest_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'embercrest', 41, 'اجمع موارد المنطقة', 5, 390, 320),
('embercrest_boss', 'The Regional Guardian', 'حارس قمم الجمر', 'embercrest', 50, 'شارك في تحدي الزعيم', 1, 1000, 800),
('frostvale_hunt', 'Frostvale Hunter', 'صياد وادي الصقيع', 'frostvale', 61, 'اهزم وحوش المنطقة', 8, 660, 380),
('frostvale_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'frostvale', 61, 'اجمع موارد المنطقة', 5, 540, 430),
('frostvale_boss', 'The Regional Guardian', 'حارس وادي الصقيع', 'frostvale', 61, 'شارك في تحدي الزعيم', 1, 1250, 950),
('duskmoor_hunt', 'Duskmoor Hunter', 'صياد مستنقع الغسق', 'duskmoor', 81, 'اهزم وحوش المنطقة', 8, 840, 480),
('duskmoor_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'duskmoor', 81, 'اجمع موارد المنطقة', 5, 690, 540),
('duskmoor_boss', 'The Regional Guardian', 'حارس مستنقع الغسق', 'duskmoor', 81, 'شارك في تحدي الزعيم', 1, 1500, 1100),
('skyreach_hunt', 'Skyreach Hunter', 'صياد الجزر السماوية', 'skyreach', 101, 'اهزم وحوش المنطقة', 8, 1020, 580),
('skyreach_gather', 'Gathering Expedition', 'رحلة جمع الموارد', 'skyreach', 101, 'اجمع موارد المنطقة', 5, 840, 650),
('skyreach_boss', 'The Regional Guardian', 'حارس الجزر السماوية', 'skyreach', 101, 'شارك في تحدي الزعيم', 1, 1750, 1250)
on conflict(quest_id) do update set title=excluded.title,title_ar=excluded.title_ar,region_id=excluded.region_id,min_level=excluded.min_level,objective=excluded.objective,objective_target=excluded.objective_target,reward_xp=excluded.reward_xp,reward_gold=excluded.reward_gold;


create table if not exists public.player_quests (
  character_id uuid not null references public.characters(id) on delete cascade,
  quest_id text not null references public.quests(quest_id) on delete cascade,
  progress integer not null default 0 check (progress >= 0),
  status text not null default 'active' check (status in ('active','completed','claimed')),
  started_at timestamptz not null default now(),
  claimed_at timestamptz,
  primary key(character_id, quest_id)
);
create table if not exists public.crafting_recipes (
  recipe_id text primary key,
  name text not null,
  name_ar text not null,
  output_item_id text not null references public.item_catalog(item_id),
  output_quantity integer not null default 1 check (output_quantity > 0),
  gold_cost bigint not null default 0 check (gold_cost >= 0)
);
create table if not exists public.recipe_ingredients (
  recipe_id text not null references public.crafting_recipes(recipe_id) on delete cascade,
  item_id text not null references public.item_catalog(item_id),
  quantity integer not null check (quantity > 0),
  primary key(recipe_id, item_id)
);

insert into public.crafting_recipes(recipe_id,name,name_ar,output_item_id,output_quantity,gold_cost) values
('recipe_basic_sword', 'Basic Adventurer Sword', 'سيف المغامر', 'weapon_guardian_1', 1, 50),
('recipe_wizard_staff', 'Apprentice Staff', 'عصا المتدرب', 'weapon_wizard_1', 1, 65),
('recipe_ninja_daggers', 'Silent Daggers', 'خناجر الصمت', 'weapon_ninja_1', 1, 70),
('recipe_samurai_katana', 'Wayfarer Katana', 'كاتانا الرحالة', 'weapon_samurai_1', 1, 75),
('recipe_health_potion', 'Health Potion', 'جرعة صحة', 'health_potion_m', 2, 15),
('recipe_mana_potion', 'Mana Potion', 'جرعة مانا', 'mana_potion_m', 2, 20),
('recipe_iron_helm', 'Iron Helm', 'خوذة حديدية', 'armor_helmet_1', 1, 40),
('recipe_forest_chest', 'Forest Chestguard', 'درع حارس الغابة', 'armor_chest_2', 1, 220),
('recipe_ember_boots', 'Ember Boots', 'أحذية الجمر', 'armor_boots_3', 1, 450),
('recipe_frost_gloves', 'Frost Gloves', 'قفازات الصقيع', 'armor_gloves_4', 1, 700),
('recipe_dusk_ring', 'Dusk Ring', 'خاتم الغسق', 'dusk_eye', 1, 1200),
('recipe_astral_seal', 'Astral Seal', 'الختم النجمي', 'astral_seal', 1, 3000)
on conflict(recipe_id) do update set name=excluded.name,name_ar=excluded.name_ar,output_item_id=excluded.output_item_id,output_quantity=excluded.output_quantity,gold_cost=excluded.gold_cost;

insert into public.recipe_ingredients(recipe_id,item_id,quantity) values
('recipe_basic_sword', 'iron_ore', 5),
('recipe_basic_sword', 'hardwood', 2),
('recipe_wizard_staff', 'hardwood', 4),
('recipe_wizard_staff', 'mana_dust', 2),
('recipe_ninja_daggers', 'iron_ore', 4),
('recipe_ninja_daggers', 'beast_hide', 2),
('recipe_samurai_katana', 'iron_ore', 6),
('recipe_samurai_katana', 'hardwood', 1),
('recipe_health_potion', 'green_herb', 3),
('recipe_health_potion', 'slime_gel', 2),
('recipe_mana_potion', 'green_herb', 2),
('recipe_mana_potion', 'mana_dust', 2),
('recipe_iron_helm', 'iron_ore', 8),
('recipe_iron_helm', 'beast_hide', 1),
('recipe_forest_chest', 'whisper_bark', 6),
('recipe_forest_chest', 'venom_crystal', 2),
('recipe_ember_boots', 'ember_stone', 5),
('recipe_ember_boots', 'fire_crystal', 3),
('recipe_frost_gloves', 'frost_shard', 6),
('recipe_frost_gloves', 'glacier_ore', 3),
('recipe_dusk_ring', 'dark_core', 2),
('recipe_dusk_ring', 'mire_pearl', 2),
('recipe_astral_seal', 'aether_crystal', 5),
('recipe_astral_seal', 'star_fragment', 3)
on conflict(recipe_id,item_id) do update set quantity=excluded.quantity;


create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_user_id uuid references auth.users(id) on delete set null,
  author_label text not null default 'ZE Team',
  title text not null check (char_length(title) between 1 and 90),
  body text not null check (char_length(body) between 1 and 1200),
  created_at timestamptz not null default now()
);
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.guilds (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 3 and 32),
  tag text not null unique check (char_length(tag) between 2 and 5),
  leader_character_id uuid not null references public.characters(id),
  description text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.guild_members (
  guild_id uuid not null references public.guilds(id) on delete cascade,
  character_id uuid not null unique references public.characters(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('leader','officer','member')),
  joined_at timestamptz not null default now(),
  primary key(guild_id, character_id)
);
create table if not exists public.market_listings (
  id uuid primary key default gen_random_uuid(),
  seller_character_id uuid not null references public.characters(id) on delete cascade,
  item_id text not null references public.item_catalog(item_id),
  quantity integer not null check (quantity > 0),
  unit_price bigint not null check (unit_price > 0),
  status text not null default 'active' check (status in ('active','sold','cancelled')),
  created_at timestamptz not null default now()
);

-- Character provisioning: new players receive starter currency. Developers receive a full test loadout.
create or replace function public.ze_provision_character()
returns trigger language plpgsql security definer set search_path = public as $$
declare is_dev boolean := false; chosen_weapon text;
begin
  insert into public.game_wallets(character_id, gold) values(new.id, 150) on conflict(character_id) do nothing;
  select exists(select 1 from public.user_roles where user_id = new.user_id and role = 'developer') into is_dev;
  if is_dev then
    update public.characters set level=120, xp=0, stat_points=0, health_stat=999, agility_stat=999,
      power_stat=999, protection_stat=999, ranking_points=999999999, boss_kills=999999 where id=new.id;
    update public.game_wallets set gold=999999999 where character_id=new.id;
    insert into public.inventory_items(character_id,item_id,quantity)
      select new.id, item_id, 9999 from public.item_catalog on conflict(character_id,item_id) do update set quantity=9999;
    chosen_weapon := case new.class_id when 'wizard' then 'weapon_wizard_6' when 'guardian' then 'weapon_guardian_6' when 'ninja' then 'weapon_ninja_6' else 'weapon_samurai_6' end;
    insert into public.character_equipment(character_id,slot,item_id) values
      (new.id,'weapon',chosen_weapon),(new.id,'helmet','armor_helmet_6'),(new.id,'chest','armor_chest_6'),
      (new.id,'gloves','armor_gloves_6'),(new.id,'boots','armor_boots_6'),(new.id,'outfit','outfit_7'),(new.id,'accessory','astral_seal')
    on conflict(character_id,slot) do update set item_id=excluded.item_id,updated_at=now();
  end if;
  return new;
end; $$;
drop trigger if exists ze_provision_character_after_insert on public.characters;
create trigger ze_provision_character_after_insert after insert on public.characters
for each row execute procedure public.ze_provision_character();

-- Apply developer loadout to already-existing allowlisted users and characters.
update public.characters c set level=120,xp=0,stat_points=0,health_stat=999,agility_stat=999,power_stat=999,
  protection_stat=999,ranking_points=999999999,boss_kills=999999
where exists(select 1 from public.user_roles r where r.user_id=c.user_id and r.role='developer');
insert into public.game_wallets(character_id,gold)
select c.id,999999999 from public.characters c join public.user_roles r on r.user_id=c.user_id and r.role='developer'
on conflict(character_id) do update set gold=excluded.gold,updated_at=now();
insert into public.inventory_items(character_id,item_id,quantity)
select c.id,i.item_id,9999 from public.characters c join public.user_roles r on r.user_id=c.user_id and r.role='developer' cross join public.item_catalog i
on conflict(character_id,item_id) do update set quantity=9999,updated_at=now();
insert into public.character_equipment(character_id,slot,item_id)
select c.id, e.slot, e.item_id
from public.characters c
join public.user_roles r on r.user_id=c.user_id and r.role='developer'
cross join lateral (values
  ('weapon', case c.class_id when 'wizard' then 'weapon_wizard_6' when 'guardian' then 'weapon_guardian_6' when 'ninja' then 'weapon_ninja_6' else 'weapon_samurai_6' end),
  ('helmet','armor_helmet_6'),('chest','armor_chest_6'),('gloves','armor_gloves_6'),
  ('boots','armor_boots_6'),('outfit','outfit_7'),('accessory','astral_seal')
) as e(slot,item_id)
on conflict(character_id,slot) do update set item_id=excluded.item_id,updated_at=now();

alter table public.characters add column if not exists region_id text not null default 'meadowvale';

-- Persistent world and boss reference catalog.
create table if not exists public.world_regions (
  region_id text primary key,
  name text not null,
  name_ar text not null,
  min_level integer not null,
  max_level integer not null,
  icon text not null,
  description text not null
);
create table if not exists public.world_monsters (
  monster_id text primary key,
  region_id text not null references public.world_regions(region_id) on delete cascade,
  name text not null,
  level integer not null,
  monster_type text not null,
  reward_xp integer not null,
  drop_item_id text references public.item_catalog(item_id)
);
create table if not exists public.world_bosses (
  boss_id text primary key,
  region_id text not null references public.world_regions(region_id) on delete cascade,
  name text not null,
  level integer not null,
  recommended_level integer not null,
  recommended_party integer not null default 4,
  description text not null
);

insert into public.world_regions(region_id,name,name_ar,min_level,max_level,icon,description) values
('meadowvale', 'Meadowvale', 'السهول الخضراء', 1, 20, '🌿', 'منطقة السهول الخضراء للمستويات 1–20. استكشفها واجمع مواردها وواجه حارسها الرئيسي.'),
('whisperwood', 'Whisperwood', 'غابة الهمس', 21, 40, '🌲', 'منطقة غابة الهمس للمستويات 21–40. استكشفها واجمع مواردها وواجه حارسها الرئيسي.'),
('embercrest', 'Embercrest', 'قمم الجمر', 41, 60, '🌋', 'منطقة قمم الجمر للمستويات 41–60. استكشفها واجمع مواردها وواجه حارسها الرئيسي.'),
('frostvale', 'Frostvale', 'وادي الصقيع', 61, 80, '❄️', 'منطقة وادي الصقيع للمستويات 61–80. استكشفها واجمع مواردها وواجه حارسها الرئيسي.'),
('duskmoor', 'Duskmoor', 'مستنقع الغسق', 81, 100, '☠️', 'منطقة مستنقع الغسق للمستويات 81–100. استكشفها واجمع مواردها وواجه حارسها الرئيسي.'),
('skyreach', 'Skyreach', 'الجزر السماوية', 101, 120, '☁️', 'منطقة الجزر السماوية للمستويات 101–120. استكشفها واجمع مواردها وواجه حارسها الرئيسي.')
on conflict(region_id) do update set name=excluded.name,name_ar=excluded.name_ar,min_level=excluded.min_level,max_level=excluded.max_level,icon=excluded.icon,description=excluded.description;

insert into public.world_monsters(monster_id,region_id,name,level,monster_type,reward_xp,drop_item_id) values
('meadowvale_mob_1', 'meadowvale', 'Green Slime', 1, 'Normal', 27, 'slime_gel'),
('meadowvale_mob_2', 'meadowvale', 'Meadow Wolf', 5, 'Fast', 39, 'green_herb'),
('meadowvale_mob_3', 'meadowvale', 'Wild Boar', 9, 'Elite', 51, 'iron_ore'),
('meadowvale_mob_4', 'meadowvale', 'Thorn Beetle', 12, 'Magic', 63, 'beast_hide'),
('meadowvale_mob_5', 'meadowvale', 'Sprout Sprite', 16, 'Rare', 75, 'hardwood'),
('whisperwood_mob_1', 'whisperwood', 'Moss Wolf', 21, 'Normal', 67, 'whisper_bark'),
('whisperwood_mob_2', 'whisperwood', 'Poison Slime', 25, 'Fast', 79, 'venom_crystal'),
('whisperwood_mob_3', 'whisperwood', 'Thorn Stalker', 29, 'Elite', 91, 'ancient_seed'),
('whisperwood_mob_4', 'whisperwood', 'Ancient Beetle', 32, 'Magic', 103, 'green_herb'),
('whisperwood_mob_5', 'whisperwood', 'Wisp', 36, 'Rare', 115, 'rune_fragment'),
('embercrest_mob_1', 'embercrest', 'Cinder Slime', 41, 'Normal', 107, 'ember_stone'),
('embercrest_mob_2', 'embercrest', 'Ash Hound', 45, 'Fast', 119, 'fire_crystal'),
('embercrest_mob_3', 'embercrest', 'Flame Sprite', 49, 'Elite', 131, 'magma_core'),
('embercrest_mob_4', 'embercrest', 'Basalt Golem', 52, 'Magic', 143, 'iron_ore'),
('embercrest_mob_5', 'embercrest', 'Ember Drake', 56, 'Rare', 155, 'mana_dust'),
('frostvale_mob_1', 'frostvale', 'Frost Wolf', 61, 'Normal', 147, 'frost_shard'),
('frostvale_mob_2', 'frostvale', 'Ice Slime', 65, 'Fast', 159, 'glacier_ore'),
('frostvale_mob_3', 'frostvale', 'Snow Golem', 69, 'Elite', 171, 'snow_essence'),
('frostvale_mob_4', 'frostvale', 'Glacier Wisp', 72, 'Magic', 183, 'moonstone'),
('frostvale_mob_5', 'frostvale', 'White Stag', 76, 'Rare', 195, 'beast_hide'),
('duskmoor_mob_1', 'duskmoor', 'Bog Lurker', 81, 'Normal', 187, 'shadow_moss'),
('duskmoor_mob_2', 'duskmoor', 'Shade Slime', 85, 'Fast', 199, 'dark_core'),
('duskmoor_mob_3', 'duskmoor', 'Mire Serpent', 89, 'Elite', 211, 'mire_pearl'),
('duskmoor_mob_4', 'duskmoor', 'Hollow Knight', 92, 'Magic', 223, 'moonstone'),
('duskmoor_mob_5', 'duskmoor', 'Night Moth', 96, 'Rare', 235, 'mana_dust'),
('skyreach_mob_1', 'skyreach', 'Cloud Sprite', 101, 'Normal', 227, 'sky_feather'),
('skyreach_mob_2', 'skyreach', 'Aether Slime', 105, 'Fast', 239, 'aether_crystal'),
('skyreach_mob_3', 'skyreach', 'Storm Roc', 109, 'Elite', 251, 'star_fragment'),
('skyreach_mob_4', 'skyreach', 'Celestial Golem', 112, 'Magic', 263, 'ancient_coin'),
('skyreach_mob_5', 'skyreach', 'Astral Wisp', 116, 'Rare', 275, 'rune_fragment')
on conflict(monster_id) do update set region_id=excluded.region_id,name=excluded.name,level=excluded.level,monster_type=excluded.monster_type,reward_xp=excluded.reward_xp,drop_item_id=excluded.drop_item_id;

insert into public.world_bosses(boss_id,region_id,name,level,recommended_level,recommended_party,description) values
('meadowvale_boss', 'meadowvale', 'Slime Monarch', 50, 50, 4, 'منطقة السهول الخضراء للمستويات 1–20. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.'),
('whisperwood_boss', 'whisperwood', 'Ancient Treant', 50, 50, 4, 'منطقة غابة الهمس للمستويات 21–40. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.'),
('embercrest_boss', 'embercrest', 'Molten Colossus', 51, 50, 4, 'منطقة قمم الجمر للمستويات 41–60. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.'),
('frostvale_boss', 'frostvale', 'Frost Warden', 71, 50, 4, 'منطقة وادي الصقيع للمستويات 61–80. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.'),
('duskmoor_boss', 'duskmoor', 'Mire Oracle', 91, 50, 4, 'منطقة مستنقع الغسق للمستويات 81–100. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.'),
('skyreach_boss', 'skyreach', 'Astral Sentinel', 111, 50, 4, 'منطقة الجزر السماوية للمستويات 101–120. استكشفها واجمع مواردها وواجه حارسها الرئيسي. تحدي زعيم جماعي.')
on conflict(boss_id) do update set region_id=excluded.region_id,name=excluded.name,level=excluded.level,recommended_level=excluded.recommended_level,recommended_party=excluded.recommended_party,description=excluded.description;


alter table public.world_regions enable row level security;
alter table public.world_monsters enable row level security;
alter table public.world_bosses enable row level security;
drop policy if exists "world_regions_read" on public.world_regions;
create policy "world_regions_read" on public.world_regions for select to authenticated using (true);
drop policy if exists "world_monsters_read" on public.world_monsters;
create policy "world_monsters_read" on public.world_monsters for select to authenticated using (true);
drop policy if exists "world_bosses_read" on public.world_bosses;
create policy "world_bosses_read" on public.world_bosses for select to authenticated using (true);
grant select on public.world_regions, public.world_monsters, public.world_bosses to authenticated;
revoke insert, update, delete on public.world_regions, public.world_monsters, public.world_bosses from anon, authenticated;


-- Trusted gameplay RPCs. They accept user_id only from the private game server; EXECUTE is revoked from clients.
create or replace function public.ze_craft_item(p_user_id uuid, p_recipe_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_character uuid; v_gold bigint; v_cost bigint; v_output text; v_qty integer; ing record; v_have integer; v_level integer; v_required integer;
begin
  select id,level into v_character,v_level from public.characters where user_id=p_user_id for update;
  if v_character is null then raise exception 'Character not found'; end if;
  select r.output_item_id,r.output_quantity,r.gold_cost,i.level_required into v_output,v_qty,v_cost,v_required from public.crafting_recipes r join public.item_catalog i on i.item_id=r.output_item_id where r.recipe_id=p_recipe_id;
  if v_output is null then raise exception 'Recipe not found'; end if;
  if v_level < v_required then raise exception 'Level requirement not met'; end if;
  select gold into v_gold from public.game_wallets where character_id=v_character for update;
  if coalesce(v_gold,0) < v_cost then raise exception 'Not enough gold'; end if;
  for ing in select item_id,quantity from public.recipe_ingredients where recipe_id=p_recipe_id loop
    select quantity into v_have from public.inventory_items where character_id=v_character and item_id=ing.item_id for update;
    if coalesce(v_have,0) < ing.quantity then raise exception 'Missing ingredient: %', ing.item_id; end if;
  end loop;
  for ing in select item_id,quantity from public.recipe_ingredients where recipe_id=p_recipe_id loop
    update public.inventory_items set quantity=quantity-ing.quantity,updated_at=now() where character_id=v_character and item_id=ing.item_id;
  end loop;
  update public.game_wallets set gold=gold-v_cost,updated_at=now() where character_id=v_character;
  insert into public.inventory_items(character_id,item_id,quantity) values(v_character,v_output,v_qty)
  on conflict(character_id,item_id) do update set quantity=public.inventory_items.quantity+excluded.quantity,updated_at=now();
  return jsonb_build_object('ok',true,'item_id',v_output,'quantity',v_qty,'gold_spent',v_cost);
end; $$;

create or replace function public.ze_vendor_trade(p_user_id uuid, p_item_id text, p_quantity integer, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_character uuid; v_gold bigint; v_owned integer; v_price bigint; v_name text; v_total bigint; v_level integer; v_required integer;
begin
  if p_quantity < 1 or p_quantity > 999 then raise exception 'Invalid quantity'; end if;
  if p_action not in ('buy','sell') then raise exception 'Invalid action'; end if;
  select id,level into v_character,v_level from public.characters where user_id=p_user_id for update;
  if v_character is null then raise exception 'Character not found'; end if;
  select vendor_price,name,level_required into v_price,v_name,v_required from public.item_catalog where item_id=p_item_id;
  if v_price is null then raise exception 'Item not found'; end if;
  if p_action='buy' and v_level < v_required then raise exception 'Level requirement not met'; end if;
  select gold into v_gold from public.game_wallets where character_id=v_character for update;
  select quantity into v_owned from public.inventory_items where character_id=v_character and item_id=p_item_id for update;
  if p_action='buy' then
    v_total := v_price * p_quantity;
    if coalesce(v_gold,0) < v_total then raise exception 'Not enough gold'; end if;
    update public.game_wallets set gold=gold-v_total,updated_at=now() where character_id=v_character;
    insert into public.inventory_items(character_id,item_id,quantity) values(v_character,p_item_id,p_quantity)
    on conflict(character_id,item_id) do update set quantity=public.inventory_items.quantity+excluded.quantity,updated_at=now();
  else
    if coalesce(v_owned,0) < p_quantity then raise exception 'Not enough items to sell'; end if;
    v_total := greatest(1,floor(v_price*0.5)::bigint) * p_quantity;
    update public.inventory_items set quantity=quantity-p_quantity,updated_at=now() where character_id=v_character and item_id=p_item_id;
    update public.game_wallets set gold=gold+v_total,updated_at=now() where character_id=v_character;
  end if;
  return jsonb_build_object('ok',true,'action',p_action,'item_id',p_item_id,'item_name',v_name,'quantity',p_quantity,'gold_change',case when p_action='buy' then -v_total else v_total end);
end; $$;

create or replace function public.ze_equip_item(p_user_id uuid, p_item_id text, p_slot text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_character uuid; v_level integer; v_owned integer; v_category text; v_required integer; v_class text;
begin
  select id,level,class_id into v_character,v_level,v_class from public.characters where user_id=p_user_id;
  if v_character is null then raise exception 'Character not found'; end if;
  select quantity into v_owned from public.inventory_items where character_id=v_character and item_id=p_item_id for update;
  if coalesce(v_owned,0)<1 then raise exception 'Item is not in inventory'; end if;
  select category,level_required into v_category,v_required from public.item_catalog where item_id=p_item_id;
  if v_category is null then raise exception 'Item not found'; end if;
  if v_level < v_required then raise exception 'Level requirement not met'; end if;
  if p_slot='weapon' and p_item_id not like 'weapon_'||v_class||'_%' then raise exception 'This weapon belongs to another class'; end if;
  if not ((p_slot='weapon' and v_category='weapon') or (p_slot='outfit' and v_category='outfit') or (p_slot='accessory' and v_category='accessory') or (p_slot in ('helmet','chest','gloves','boots') and v_category='armor' and p_item_id like 'armor_'||p_slot||'_%')) then
    raise exception 'Item cannot be equipped in this slot';
  end if;
  insert into public.character_equipment(character_id,slot,item_id) values(v_character,p_slot,p_item_id)
  on conflict(character_id,slot) do update set item_id=excluded.item_id,updated_at=now();
  return jsonb_build_object('ok',true,'slot',p_slot,'item_id',p_item_id);
end; $$;

create or replace function public.ze_start_quest(p_user_id uuid, p_quest_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_character uuid; v_level integer; v_min integer;
begin
  select id,level into v_character,v_level from public.characters where user_id=p_user_id;
  if v_character is null then raise exception 'Character not found'; end if;
  select min_level into v_min from public.quests where quest_id=p_quest_id;
  if v_min is null then raise exception 'Quest not found'; end if;
  if v_level < v_min then raise exception 'Level requirement not met'; end if;
  insert into public.player_quests(character_id,quest_id,progress,status) values(v_character,p_quest_id,0,'active')
  on conflict(character_id,quest_id) do nothing;
  return jsonb_build_object('ok',true,'quest_id',p_quest_id);
end; $$;

create or replace function public.ze_claim_quest(p_user_id uuid, p_quest_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_character uuid; v_status text; v_xp integer; v_gold integer; v_level integer; v_current_xp integer; v_points integer; v_need integer;
begin
  select id,level,xp,stat_points into v_character,v_level,v_current_xp,v_points from public.characters where user_id=p_user_id for update;
  if v_character is null then raise exception 'Character not found'; end if;
  select pq.status,q.reward_xp,q.reward_gold into v_status,v_xp,v_gold
    from public.player_quests pq join public.quests q on q.quest_id=pq.quest_id
    where pq.character_id=v_character and pq.quest_id=p_quest_id for update of pq;
  if v_status is distinct from 'completed' then raise exception 'Quest is not complete'; end if;
  update public.player_quests set status='claimed',claimed_at=now() where character_id=v_character and quest_id=p_quest_id;
  update public.game_wallets set gold=gold+v_gold,updated_at=now() where character_id=v_character;
  v_current_xp := v_current_xp + v_xp;
  while v_level < 120 loop
    v_need := floor(45 + v_level*v_level*2.5);
    exit when v_current_xp < v_need;
    v_current_xp := v_current_xp-v_need; v_level := v_level+1; v_points := v_points+1;
  end loop;
  update public.characters set level=v_level,xp=v_current_xp,stat_points=v_points,ranking_points=ranking_points+5 where id=v_character;
  return jsonb_build_object('ok',true,'reward_xp',v_xp,'reward_gold',v_gold,'level',v_level,'xp',v_current_xp,'stat_points',v_points);
end; $$;

revoke all on function public.ze_craft_item(uuid,text) from public, anon, authenticated;
revoke all on function public.ze_vendor_trade(uuid,text,integer,text) from public, anon, authenticated;
revoke all on function public.ze_equip_item(uuid,text,text) from public, anon, authenticated;
revoke all on function public.ze_start_quest(uuid,text) from public, anon, authenticated;
revoke all on function public.ze_claim_quest(uuid,text) from public, anon, authenticated;
grant execute on function public.ze_craft_item(uuid,text) to service_role;
grant execute on function public.ze_vendor_trade(uuid,text,integer,text) to service_role;
grant execute on function public.ze_equip_item(uuid,text,text) to service_role;
grant execute on function public.ze_start_quest(uuid,text) to service_role;
grant execute on function public.ze_claim_quest(uuid,text) to service_role;

-- Security: role assignment and game progression are server/database controlled.
alter table public.developer_allowlist enable row level security;
alter table public.user_roles enable row level security;
alter table public.item_catalog enable row level security;
alter table public.game_wallets enable row level security;
alter table public.character_equipment enable row level security;
alter table public.quests enable row level security;
alter table public.player_quests enable row level security;
alter table public.crafting_recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.announcements enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.guilds enable row level security;
alter table public.guild_members enable row level security;
alter table public.market_listings enable row level security;

drop policy if exists "user_roles_read_own" on public.user_roles;
create policy "user_roles_read_own" on public.user_roles for select to authenticated using (auth.uid()=user_id);
drop policy if exists "item_catalog_read" on public.item_catalog;
create policy "item_catalog_read" on public.item_catalog for select to authenticated using (true);
drop policy if exists "wallet_read_own" on public.game_wallets;
create policy "wallet_read_own" on public.game_wallets for select to authenticated using (exists(select 1 from public.characters c where c.id=character_id and c.user_id=auth.uid()));
drop policy if exists "equipment_read_own" on public.character_equipment;
create policy "equipment_read_own" on public.character_equipment for select to authenticated using (exists(select 1 from public.characters c where c.id=character_id and c.user_id=auth.uid()));
drop policy if exists "quests_read" on public.quests;
create policy "quests_read" on public.quests for select to authenticated using (true);
drop policy if exists "player_quests_read_own" on public.player_quests;
create policy "player_quests_read_own" on public.player_quests for select to authenticated using (exists(select 1 from public.characters c where c.id=character_id and c.user_id=auth.uid()));
drop policy if exists "recipes_read" on public.crafting_recipes;
create policy "recipes_read" on public.crafting_recipes for select to authenticated using (true);
drop policy if exists "ingredients_read" on public.recipe_ingredients;
create policy "ingredients_read" on public.recipe_ingredients for select to authenticated using (true);
drop policy if exists "announcements_read" on public.announcements;
create policy "announcements_read" on public.announcements for select to authenticated using (true);
drop policy if exists "push_select_own" on public.push_subscriptions;
create policy "push_select_own" on public.push_subscriptions for select to authenticated using (auth.uid()=user_id);
drop policy if exists "push_insert_own" on public.push_subscriptions;
create policy "push_insert_own" on public.push_subscriptions for insert to authenticated with check (auth.uid()=user_id);
drop policy if exists "push_update_own" on public.push_subscriptions;
create policy "push_update_own" on public.push_subscriptions for update to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "push_delete_own" on public.push_subscriptions;
create policy "push_delete_own" on public.push_subscriptions for delete to authenticated using (auth.uid()=user_id);
drop policy if exists "guilds_read" on public.guilds;
create policy "guilds_read" on public.guilds for select to authenticated using (true);
drop policy if exists "guild_members_read" on public.guild_members;
create policy "guild_members_read" on public.guild_members for select to authenticated using (true);
drop policy if exists "market_read_active" on public.market_listings;
create policy "market_read_active" on public.market_listings for select to authenticated using (status='active');

-- Grants are deliberately read-only for clients except their own push subscription row.
revoke all on public.developer_allowlist, public.user_roles, public.item_catalog, public.game_wallets,
  public.character_equipment, public.quests, public.player_quests, public.crafting_recipes,
  public.recipe_ingredients, public.announcements, public.push_subscriptions,
  public.guilds, public.guild_members, public.market_listings from anon, authenticated;
grant select on public.user_roles, public.item_catalog, public.game_wallets, public.character_equipment,
  public.quests, public.player_quests, public.crafting_recipes, public.recipe_ingredients,
  public.announcements, public.guilds, public.guild_members, public.market_listings to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
create index if not exists announcements_created_idx on public.announcements(created_at desc);
create index if not exists market_listings_active_idx on public.market_listings(status,created_at desc);
create index if not exists guild_members_character_idx on public.guild_members(character_id);

-- Enable Realtime for global announcement feed where the default publication exists.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='announcements') then
    alter publication supabase_realtime add table public.announcements;
  end if;
end $$;

-- Developer email allowlist and roles are not readable or writable by clients.
revoke all on public.developer_allowlist from anon, authenticated;
revoke insert, update, delete on public.user_roles from anon, authenticated;

grant usage on schema public to service_role;
grant all on public.developer_allowlist, public.user_roles, public.item_catalog, public.game_wallets,
  public.character_equipment, public.quests, public.player_quests, public.crafting_recipes,
  public.recipe_ingredients, public.announcements, public.push_subscriptions,
  public.guilds, public.guild_members, public.market_listings, public.world_regions,
  public.world_monsters, public.world_bosses to service_role;
