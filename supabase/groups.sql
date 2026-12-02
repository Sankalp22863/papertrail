-- Friends, reading groups, and papers shared into groups.
-- Run once in the Supabase SQL editor, after schema.sql. Safe to re-run.
--
-- Rules enforced here (not only in the app):
--  * You can only add someone to a group after they accepted your friend request.
--  * Only members see a group, its members, and what was shared into it.
--  * Shared papers are snapshots of summary fields; private libraries, notes, and PDFs stay private.
--  * At most 10 people can share the same paper (one tile) in a group.
--  * Only the group owner adds or removes people. Leaving or being removed deletes your shares there.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  avatar_url text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists profiles_email on public.profiles (lower(email));

create table if not exists public.friendships (
  requester uuid not null references auth.users(id) on delete cascade,
  addressee uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

create table if not exists public.reading_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.reading_group_members (
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists reading_group_members_user on public.reading_group_members (user_id);

create table if not exists public.group_shares (
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tile_id uuid not null,
  paper_id text not null check (char_length(paper_id) between 1 and 100),
  paper_keys text[] not null check (cardinality(paper_keys) between 1 and 3),
  paper jsonb not null check (jsonb_typeof(paper) = 'object' and pg_column_size(paper) < 32000),
  shared_at timestamptz not null default now(),
  primary key (group_id, user_id, tile_id)
);
create index if not exists group_shares_tile on public.group_shares (group_id, tile_id);

-- Helpers run with the owner's rights so policies can look at membership without recursing.
create or replace function public.is_group_member(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reading_group_members m where m.group_id = target and m.user_id = auth.uid());
$$;
create or replace function public.is_group_owner(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reading_groups g where g.id = target and g.owner_id = auth.uid());
$$;
-- Only answers about the caller's own friendships.
drop function if exists public.are_friends(uuid);
create or replace function public.are_friends(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f where f.status = 'accepted'
    and ((f.requester = auth.uid() and f.addressee = other) or (f.requester = other and f.addressee = auth.uid())));
$$;
-- You can see your own profile, anyone you have a friendship or request with, and fellow group members.
create or replace function public.can_see_profile(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    target = auth.uid()
    or exists (select 1 from public.friendships f where (f.requester = auth.uid() and f.addressee = target) or (f.requester = target and f.addressee = auth.uid()))
    or exists (select 1 from public.reading_group_members mine join public.reading_group_members theirs using (group_id)
               where mine.user_id = auth.uid() and theirs.user_id = target));
$$;
-- Copies name, email, and photo from the sign-in provider; clients cannot set their own email.
create or replace function public.ensure_profile(target uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.profiles (id, email, display_name, avatar_url, updated_at)
  select u.id, coalesce(u.email, ''),
    left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
    left(coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', ''), 500), now()
  from auth.users u where u.id = target
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, avatar_url = excluded.avatar_url, updated_at = now();
$$;

create or replace function public.sync_profile() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform public.ensure_profile(auth.uid());
end $$;

create or replace function public.request_friend(friend_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other uuid;
begin
  if me is null then raise exception 'Sign in to add friends.'; end if;
  select u.id into other from auth.users u where lower(u.email) = lower(btrim(friend_email)) limit 1;
  if other is null then raise exception 'No Papertrail account uses that email yet. Ask them to sign in once first.'; end if;
  if other = me then raise exception 'That is your own email.'; end if;
  perform public.ensure_profile(me);
  perform public.ensure_profile(other);
  if exists (select 1 from public.friendships where requester = other and addressee = me and status = 'pending') then
    update public.friendships set status = 'accepted' where requester = other and addressee = me;
    return 'accepted';
  end if;
  if exists (select 1 from public.friendships where (requester = me and addressee = other) or (requester = other and addressee = me)) then
    return (select status from public.friendships where (requester = me and addressee = other) or (requester = other and addressee = me));
  end if;
  insert into public.friendships (requester, addressee) values (me, other);
  return 'pending';
end $$;

create or replace function public.respond_friend(other uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if accept then
    update public.friendships set status = 'accepted' where requester = other and addressee = auth.uid() and status = 'pending';
  else
    delete from public.friendships where requester = other and addressee = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'That friend request is no longer pending.'; end if;
end $$;

create or replace function public.create_reading_group(group_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); created uuid;
begin
  if me is null then raise exception 'Sign in to create a group.'; end if;
  insert into public.reading_groups (name, owner_id) values (btrim(group_name), me) returning id into created;
  insert into public.reading_group_members (group_id, user_id) values (created, me);
  return created;
end $$;

create or replace function public.add_group_member(target uuid, friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not public.is_group_owner(target) then raise exception 'Only the group owner can add people.'; end if;
  if not public.are_friends(friend) then raise exception 'You can only add people who accepted your friend request.'; end if;
  insert into public.reading_group_members (group_id, user_id) values (target, friend) on conflict do nothing;
end $$;

-- Shares (or re-shares) one library paper into a group. Papers with any matching
-- DOI/arXiv/title key join the same tile, and a tile holds at most 10 people.
create or replace function public.share_paper(target uuid, library_paper_id text, keys text[], snapshot jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tile uuid; sharers int;
begin
  if me is null then raise exception 'Sign in to share papers.'; end if;
  if not public.is_group_member(target) then raise exception 'You are not a member of this group.'; end if;
  keys := array(select distinct k from unnest(keys) k where char_length(k) between 5 and 300);
  if cardinality(keys) = 0 then raise exception 'Add a DOI, arXiv link, or a longer title before sharing this paper.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text, 0));
  select s.tile_id into tile from public.group_shares s
    where s.group_id = target and s.user_id <> me and s.paper_keys && keys order by s.shared_at limit 1;
  delete from public.group_shares s where s.group_id = target and s.user_id = me and (s.paper_id = library_paper_id or s.paper_keys && keys);
  if tile is null then tile := gen_random_uuid(); end if;
  select count(distinct s.user_id) into sharers from public.group_shares s where s.group_id = target and s.tile_id = tile;
  if sharers >= 10 then raise exception 'Already shared by 10 people in this group, the most one paper can have.'; end if;
  insert into public.group_shares (group_id, user_id, tile_id, paper_id, paper_keys, paper) values (target, me, tile, library_paper_id, keys, snapshot);
  return tile;
end $$;

-- Leaving or being removed from a group takes your shared papers out of it.
create or replace function public.drop_member_shares() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.group_shares where group_id = old.group_id and user_id = old.user_id;
  return old;
end $$;
drop trigger if exists drop_member_shares on public.reading_group_members;
create trigger drop_member_shares after delete on public.reading_group_members for each row execute function public.drop_member_shares();

-- Accounts created before this file ran can be found by email straight away.
insert into public.profiles (id, email, display_name, avatar_url)
select u.id, coalesce(u.email, ''), left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
  left(coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', ''), 500)
from auth.users u on conflict (id) do nothing;

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.reading_groups enable row level security;
alter table public.reading_group_members enable row level security;
alter table public.group_shares enable row level security;
revoke all on public.profiles, public.friendships, public.reading_groups, public.reading_group_members, public.group_shares from anon, authenticated;
grant select on public.profiles, public.friendships, public.reading_groups, public.reading_group_members, public.group_shares to authenticated;
grant delete on public.friendships, public.reading_groups, public.reading_group_members, public.group_shares to authenticated;
grant update (name) on public.reading_groups to authenticated;

drop policy if exists "See related profiles" on public.profiles;
create policy "See related profiles" on public.profiles for select to authenticated using (public.can_see_profile(id));

drop policy if exists "See own friendships" on public.friendships;
drop policy if exists "Remove own friendships" on public.friendships;
create policy "See own friendships" on public.friendships for select to authenticated using ((select auth.uid()) in (requester, addressee));
create policy "Remove own friendships" on public.friendships for delete to authenticated using ((select auth.uid()) in (requester, addressee));

drop policy if exists "Members see group" on public.reading_groups;
drop policy if exists "Owner renames group" on public.reading_groups;
drop policy if exists "Owner deletes group" on public.reading_groups;
create policy "Members see group" on public.reading_groups for select to authenticated using (public.is_group_member(id));
create policy "Owner renames group" on public.reading_groups for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owner deletes group" on public.reading_groups for delete to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists "Members see members" on public.reading_group_members;
drop policy if exists "Leave or remove members" on public.reading_group_members;
create policy "Members see members" on public.reading_group_members for select to authenticated using (public.is_group_member(group_id));
-- Members may leave; the owner may remove others (the owner deletes the group instead of leaving).
create policy "Leave or remove members" on public.reading_group_members for delete to authenticated using (
  case when public.is_group_owner(group_id) then user_id <> (select auth.uid()) else user_id = (select auth.uid()) end);

drop policy if exists "Members see shares" on public.group_shares;
drop policy if exists "Unshare own or as owner" on public.group_shares;
create policy "Members see shares" on public.group_shares for select to authenticated using (public.is_group_member(group_id));
create policy "Unshare own or as owner" on public.group_shares for delete to authenticated using (
  user_id = (select auth.uid()) or public.is_group_owner(group_id));

revoke all on function public.is_group_member(uuid), public.is_group_owner(uuid), public.are_friends(uuid), public.can_see_profile(uuid),
  public.ensure_profile(uuid), public.sync_profile(), public.request_friend(text), public.respond_friend(uuid, boolean),
  public.create_reading_group(text), public.add_group_member(uuid, uuid), public.share_paper(uuid, text, text[], jsonb), public.drop_member_shares() from public, anon, authenticated;
-- Then allow only what the app calls (helpers used inside policies included).
grant execute on function public.is_group_member(uuid), public.is_group_owner(uuid), public.are_friends(uuid), public.can_see_profile(uuid),
  public.sync_profile(), public.request_friend(text), public.respond_friend(uuid, boolean),
  public.create_reading_group(text), public.add_group_member(uuid, uuid), public.share_paper(uuid, text, text[], jsonb) to authenticated;
