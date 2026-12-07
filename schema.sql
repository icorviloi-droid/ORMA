-- ORMA: shema baze za Supabase. Zalijepi cijelu datoteku u SQL Editor i stisni Run.
-- Moze se pokrenuti vise puta bez stete.

create table if not exists public.docs (
  collection text not null,
  id text not null,
  owner uuid not null default auth.uid(),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
create index if not exists docs_owner_idx on public.docs(owner);
create index if not exists docs_collection_idx on public.docs(collection);
alter table public.docs enable row level security;
alter table public.docs replica identity full;

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admins enable row level security;

-- Pomocne funkcije
create or replace function public.shares_closet(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select a = auth.uid() or exists (
    select 1 from public.docs c
    where c.collection = 'closets'
      and c.data->'members' ? auth.uid()::text
      and c.data->'members' ? a::text)
$$;

create or replace function public.item_owner(item text) returns uuid
language sql stable security definer set search_path = public as $$
  select owner from public.docs where collection = 'items' and id = item
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

create or replace function public.is_member(closet text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.docs c
    where c.collection = 'closets' and c.id = closet and c.data->'members' ? auth.uid()::text)
$$;

-- Pravila pristupa (Row Level Security)
drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select to authenticated using (
  case collection
    when 'closets' then data->'members' ? auth.uid()::text
    when 'items' then owner = auth.uid() or (public.shares_closet(owner) and coalesce(data->>'shared','false') = 'true')
    when 'outfits' then owner = auth.uid() or (public.shares_closet(owner) and coalesce(data->>'shared','false') = 'true')
    when 'bookings' then owner = auth.uid() or public.item_owner(data->>'item') = auth.uid() or public.shares_closet(owner)
    when 'messages' then public.is_member(data->>'closet')
    when 'notifs' then data->>'recipient' = auth.uid()::text
    else owner = auth.uid()
  end);

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  owner = auth.uid() and (
    collection in ('closets','items','bookings','outfits')
    or (collection = 'messages' and public.is_member(data->>'closet'))
    or (collection = 'notifs' and public.shares_closet((data->>'recipient')::uuid))));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
using (
  case collection
    when 'closets' then data->'members' ? auth.uid()::text
    when 'items' then owner = auth.uid() or (public.shares_closet(owner) and coalesce(data->>'shared','false') = 'true')
    when 'bookings' then owner = auth.uid() or public.item_owner(data->>'item') = auth.uid()
    when 'notifs' then data->>'recipient' = auth.uid()::text
    else owner = auth.uid()
  end)
with check (
  case collection
    when 'closets' then true
    when 'items' then owner = auth.uid() or public.shares_closet(owner)
    when 'bookings' then owner = auth.uid() or public.item_owner(data->>'item') = auth.uid()
    when 'notifs' then data->>'recipient' = auth.uid()::text
    else owner = auth.uid()
  end);

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated using (
  owner = auth.uid() or (collection = 'bookings' and public.item_owner(data->>'item') = auth.uid())
  or (collection = 'notifs' and data->>'recipient' = auth.uid()::text));

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Profil se pravi sam pri registraciji
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', ''))
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Djelomicna izmjena dokumenta (poštuje pravila pristupa)
create or replace function public.doc_update(p_collection text, p_id text, p_patch jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  update public.docs set data = data || p_patch, updated_at = now()
  where collection = p_collection and id = p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found_or_denied'; end if;
  return n;
end $$;

-- Ulazak u ormar kodom (kod mora poznavati, popis ormara nije javan)
create or replace function public.join_closet(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; me text := auth.uid()::text;
begin
  if auth.uid() is null then raise exception 'auth'; end if;
  select * into c from public.docs where collection = 'closets' and id = upper(p_code);
  if not found then return null; end if;
  if c.data->'members' ? me then
    return jsonb_build_object('name', c.data->>'name', 'already', true);
  end if;
  update public.docs
     set data = jsonb_set(data, '{members}', coalesce(data->'members','[]'::jsonb) || to_jsonb(me)), updated_at = now()
   where collection = 'closets' and id = c.id;
  return jsonb_build_object('name', c.data->>'name', 'already', false);
end $$;

-- Pregled za vlasnicu: emailovi i brojke, bez sadrzaja privatnih komada
create or replace function public.admin_users() returns table (
  user_id uuid, user_email text, user_name text, joined timestamptz, last_login timestamptz,
  n_items bigint, n_wishes bigint, n_bookings bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return query
    select u.id, u.email::text, coalesce(p.name,''), u.created_at, u.last_sign_in_at,
      (select count(*) from public.docs d where d.owner = u.id and d.collection = 'items' and coalesce(d.data->>'wish','false') <> 'true'),
      (select count(*) from public.docs d where d.owner = u.id and d.collection = 'items' and coalesce(d.data->>'wish','false') = 'true'),
      (select count(*) from public.docs d where d.owner = u.id and d.collection = 'bookings')
    from auth.users u left join public.profiles p on p.id = u.id
    order by u.created_at desc;
end $$;

-- Dozvole
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- Realtime (zivo osvjezavanje)
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;
