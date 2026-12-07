-- Pokreni ovo JEDNOM u Supabase SQL Editoru (dodaje chat i obavijesti). Sigurno je pokrenuti više puta.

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

