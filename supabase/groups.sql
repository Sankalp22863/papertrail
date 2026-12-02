-- Friends, reading groups, and papers shared into groups.
-- Run once in the Supabase SQL editor, after schema.sql. Safe to re-run.
--
-- Rules enforced here (not only in the app):
--  * You can only add someone to a group after they accepted your friend request.
--  * Only members see a group, its members, and what was shared into it.
--  * Shared papers are snapshots of the summary, plus (if the sharer ticks them) personal notes and the
--    annotated PDF. Members may open a PDF only while it is shared into one of their groups, and a share
--    can only point at the sharer's own file. Star ratings and the rest of the library stay private.
--  * At most 10 people can share the same paper (one tile) in a group.
--  * Group roles: admins add friends, remove members, promote members, and take down shared papers;
--    members share and leave. The owner (creator) is always an admin and alone can remove or demote
--    admins and delete the group. Leaving or being removed deletes your shares there.
--  * Shared projects: the owner adds friends; every member edits the project (saves are
--    versioned, so simultaneous edits never overwrite each other); only the owner deletes it.
--  * Email invites: anyone can invite a friend; group admins invite to their group; project owners
--    to their shared project. An invite works once, for 7 days, and only for the invited email
--    address; accepting it also makes the two people friends. At most 20 invites per person per day.
--  * Shared projects hold each member's own version of a paper (project_shares), like group tiles:
--    at most 10 people per paper, PDFs readable by members only while shared there.
--  * Groups may have a meeting time (weekly or one-time, in a time zone), set only by admins.
--  * Every account gets a unique user ID (e.g. ada_4821) that friends can use instead of an email.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  avatar_url text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists profiles_email on public.profiles (lower(email));
-- Public user ID for friend requests: 3-20 lowercase letters, digits, or underscores.
alter table public.profiles add column if not exists handle text;
alter table public.profiles drop constraint if exists profiles_handle_format;
alter table public.profiles add constraint profiles_handle_format check (handle ~ '^[a-z0-9_]{3,20}$');
create unique index if not exists profiles_handle on public.profiles (handle);

create table if not exists public.friendships (
  requester uuid not null references auth.users(id) on delete cascade,
  addressee uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
-- When the request was accepted (older friendships fall back to created_at).
alter table public.friendships add column if not exists accepted_at timestamptz;
-- Friendships from before this column: the request time is the best guess, and keeps a later invite from resetting it.
update public.friendships set accepted_at = created_at where status = 'accepted' and accepted_at is null;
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
alter table public.reading_group_members add column if not exists role text not null default 'member';
alter table public.reading_group_members drop constraint if exists reading_group_members_role;
alter table public.reading_group_members add constraint reading_group_members_role check (role in ('admin', 'member'));
-- Owners of groups created before roles existed become admins.
update public.reading_group_members m set role = 'admin' from public.reading_groups g
  where g.id = m.group_id and g.owner_id = m.user_id and m.role <> 'admin';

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
create index if not exists group_shares_pdf on public.group_shares ((paper->'pdf'->>'path'));

-- Projects shared with friends. Private projects stay in the owner's library document instead.
create table if not exists public.shared_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 1000000),
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create table if not exists public.project_members (
  project_id uuid not null references public.shared_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index if not exists project_members_user on public.project_members (user_id);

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
create or replace function public.is_group_admin(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reading_group_members m where m.group_id = target and m.user_id = auth.uid() and m.role = 'admin');
$$;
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
               where mine.user_id = auth.uid() and theirs.user_id = target)
    or exists (select 1 from public.project_members mine join public.project_members theirs using (project_id)
               where mine.user_id = auth.uid() and theirs.user_id = target));
$$;
create or replace function public.is_project_member(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members m where m.project_id = target and m.user_id = auth.uid());
$$;
create or replace function public.is_project_owner(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_projects p where p.id = target and p.owner_id = auth.uid());
$$;
-- A free user ID built from the email name plus 4 digits, e.g. ada_4821.
create or replace function public.new_handle(seed text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare base text; candidate text;
begin
  base := left(regexp_replace(lower(coalesce(seed, '')), '[^a-z0-9_]', '', 'g'), 14);
  if char_length(base) < 3 then base := 'reader'; end if;
  for tries in 1..200 loop
    candidate := base || '_' || case when tries <= 20 then lpad(floor(random() * 10000)::int::text, 4, '0') else substr(md5(random()::text), 1, 5) end;
    if not exists (select 1 from public.profiles where handle = candidate) then return candidate; end if;
  end loop;
  raise exception 'Could not pick a free user ID. Please try again.';
end $$;
-- Copies name, email, and photo from the sign-in provider; clients cannot set their own email.
-- The first time, it also assigns a user ID; after that the ID only changes through set_handle.
create or replace function public.ensure_profile(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u record;
begin
  select * into u from auth.users where id = target;
  if not found then return; end if;
  if exists (select 1 from public.profiles where id = target) then
    update public.profiles set email = coalesce(u.email, ''),
      display_name = left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
      avatar_url = left(coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', ''), 500),
      handle = coalesce(handle, public.new_handle(split_part(coalesce(u.email, ''), '@', 1))), updated_at = now()
    where id = target;
  else
    insert into public.profiles (id, email, display_name, avatar_url, handle) values (target, coalesce(u.email, ''),
      left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
      left(coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', ''), 500),
      public.new_handle(split_part(coalesce(u.email, ''), '@', 1)));
  end if;
end $$;

-- Lets you pick your own user ID if it is free.
create or replace function public.set_handle(wanted text) returns text
language plpgsql security definer set search_path = '' as $$
declare h text := lower(ltrim(btrim(wanted), '@'));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if h !~ '^[a-z0-9_]{3,20}$' then raise exception 'User IDs are 3-20 characters: lowercase letters, numbers, and underscores.'; end if;
  if exists (select 1 from public.profiles where handle = h and id <> auth.uid()) then raise exception 'The user ID @% is taken.', h; end if;
  perform public.ensure_profile(auth.uid());
  update public.profiles set handle = h, updated_at = now() where id = auth.uid();
  return h;
end $$;

create or replace function public.sync_profile() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform public.ensure_profile(auth.uid());
end $$;

-- Sends a friend request to a user ID (ada_4821 or @ada_4821) or an email address.
drop function if exists public.request_friend(text);
create or replace function public.request_friend(target text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); other uuid; wanted text := lower(ltrim(btrim(coalesce(target, '')), '@'));
begin
  if me is null then raise exception 'Sign in to add friends.'; end if;
  if position('@' in wanted) > 0 then
    select u.id into other from auth.users u where lower(u.email) = wanted limit 1;
  else
    select p.id into other from public.profiles p where p.handle = wanted;
  end if;
  if other is null then raise exception 'No Papertrail user has that user ID or email. They need to sign in once first.'; end if;
  if other = me then raise exception 'That is you.'; end if;
  perform public.ensure_profile(me);
  perform public.ensure_profile(other);
  if exists (select 1 from public.friendships where requester = other and addressee = me and status = 'pending') then
    update public.friendships set status = 'accepted', accepted_at = now() where requester = other and addressee = me;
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
    update public.friendships set status = 'accepted', accepted_at = now() where requester = other and addressee = auth.uid() and status = 'pending';
  else
    delete from public.friendships where requester = other and addressee = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'That friend request is no longer pending.'; end if;
end $$;

-- Unfriends someone, or withdraws/declines a waiting request. Refused while the two of you share a group.
create or replace function public.remove_friend(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); together text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.friendships where status = 'accepted' and ((requester = me and addressee = other) or (requester = other and addressee = me))) then
    select g.name into together from public.reading_groups g
      join public.reading_group_members a on a.group_id = g.id and a.user_id = me
      join public.reading_group_members b on b.group_id = g.id and b.user_id = other
      order by g.created_at limit 1;
    if together is not null then
      raise exception 'You can''t unfriend this person while you are both in the group "%". Leave that group, or remove them from it, first.', together;
    end if;
  end if;
  delete from public.friendships where (requester = me and addressee = other) or (requester = other and addressee = me);
  if not found then raise exception 'You are not connected with this person.'; end if;
end $$;

create or replace function public.create_reading_group(group_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); created uuid;
begin
  if me is null then raise exception 'Sign in to create a group.'; end if;
  insert into public.reading_groups (name, owner_id) values (btrim(group_name), me) returning id into created;
  insert into public.reading_group_members (group_id, user_id, role) values (created, me, 'admin');
  return created;
end $$;

create or replace function public.add_group_member(target uuid, friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not public.is_group_admin(target) then raise exception 'Only group admins can add people.'; end if;
  if not public.are_friends(friend) then raise exception 'You can only add people who accepted your friend request.'; end if;
  insert into public.reading_group_members (group_id, user_id) values (target, friend) on conflict do nothing;
end $$;

-- Admins promote members; only the owner demotes admins. The owner's own role never changes.
create or replace function public.set_member_role(target uuid, member uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare was text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if new_role not in ('admin', 'member') then raise exception 'Roles are admin or member.'; end if;
  if not public.is_group_admin(target) then raise exception 'Only group admins can change roles.'; end if;
  if exists (select 1 from public.reading_groups where id = target and owner_id = member) then raise exception 'The group owner is always an admin.'; end if;
  select role into was from public.reading_group_members where group_id = target and user_id = member;
  if was is null then raise exception 'That person is not in this group.'; end if;
  if was = 'admin' and new_role = 'member' and not public.is_group_owner(target) then raise exception 'Only the group owner can remove admin rights.'; end if;
  update public.reading_group_members set role = new_role where group_id = target and user_id = member;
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
  -- A shared PDF must be the sharer's own upload (their folder in the private papers bucket).
  if snapshot ? 'pdf' and coalesce(snapshot->'pdf'->>'path', '') not like me::text || '/%' then
    raise exception 'You can only share your own annotated PDF.';
  end if;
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

-- Turns a project into a shared one owned by the caller.
create or replace function public.create_shared_project(project jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare created uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to share a project.'; end if;
  insert into public.shared_projects (owner_id, data, updated_by) values (auth.uid(), project, auth.uid()) returning id into created;
  insert into public.project_members (project_id, user_id) values (created, auth.uid());
  return created;
end $$;

-- Saves only if nobody saved since the caller loaded `expected`; returns the new version, or null on a clash
-- (the app then reloads, re-applies its change, and tries again).
create or replace function public.save_shared_project(target uuid, project jsonb, expected integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare saved integer;
begin
  if not public.is_project_member(target) then raise exception 'You are not a member of this project.'; end if;
  update public.shared_projects set data = project, version = version + 1, updated_at = now(), updated_by = auth.uid()
    where id = target and version = expected returning version into saved;
  return saved;
end $$;

create or replace function public.add_project_member(target uuid, friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_project_owner(target) then raise exception 'Only the project owner can add people.'; end if;
  if not public.are_friends(friend) then raise exception 'You can only add people who accepted your friend request.'; end if;
  insert into public.project_members (project_id, user_id) values (target, friend) on conflict do nothing;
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

-- Accounts created before this file ran get a profile and user ID straight away (one at a time, so IDs stay unique).
do $$
declare r record;
begin
  for r in select u.id from auth.users u left join public.profiles p on p.id = u.id where p.id is null or p.handle is null loop
    perform public.ensure_profile(r.id);
  end loop;
end $$;
alter table public.profiles alter column handle set not null;

alter table public.profiles enable row level security;
alter table public.shared_projects enable row level security;
alter table public.project_members enable row level security;
revoke all on public.shared_projects, public.project_members from anon, authenticated;
grant select on public.shared_projects, public.project_members to authenticated;
grant delete on public.shared_projects, public.project_members to authenticated;
alter table public.friendships enable row level security;
alter table public.reading_groups enable row level security;
alter table public.reading_group_members enable row level security;
alter table public.group_shares enable row level security;
revoke all on public.profiles, public.friendships, public.reading_groups, public.reading_group_members, public.group_shares from anon, authenticated;
grant select on public.profiles, public.friendships, public.reading_groups, public.reading_group_members, public.group_shares to authenticated;
revoke delete on public.friendships from authenticated;
grant delete on public.reading_groups, public.reading_group_members, public.group_shares to authenticated;
grant update (name) on public.reading_groups to authenticated;

drop policy if exists "See related profiles" on public.profiles;
create policy "See related profiles" on public.profiles for select to authenticated using (public.can_see_profile(id));

drop policy if exists "See own friendships" on public.friendships;
drop policy if exists "Remove own friendships" on public.friendships;
create policy "See own friendships" on public.friendships for select to authenticated using ((select auth.uid()) in (requester, addressee));
-- Removing goes through remove_friend(), which refuses while you share a group.

drop policy if exists "Members see group" on public.reading_groups;
drop policy if exists "Owner renames group" on public.reading_groups;
drop policy if exists "Admins rename group" on public.reading_groups;
drop policy if exists "Owner deletes group" on public.reading_groups;
create policy "Members see group" on public.reading_groups for select to authenticated using (public.is_group_member(id));
create policy "Admins rename group" on public.reading_groups for update to authenticated using (public.is_group_admin(id)) with check (public.is_group_admin(id));
create policy "Owner deletes group" on public.reading_groups for delete to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists "Members see members" on public.reading_group_members;
drop policy if exists "Leave or remove members" on public.reading_group_members;
create policy "Members see members" on public.reading_group_members for select to authenticated using (public.is_group_member(group_id));
-- Anyone but the owner may leave. Admins remove members; only the owner removes admins.
-- (The owner deletes the group instead of leaving.)
create policy "Leave or remove members" on public.reading_group_members for delete to authenticated using (
  case when public.is_group_owner(group_id) then user_id <> (select auth.uid())
       when public.is_group_admin(group_id) then user_id = (select auth.uid()) or role = 'member'
       else user_id = (select auth.uid()) end);

drop policy if exists "Members see shares" on public.group_shares;
drop policy if exists "Unshare own or as owner" on public.group_shares;
drop policy if exists "Unshare own or as admin" on public.group_shares;
create policy "Members see shares" on public.group_shares for select to authenticated using (public.is_group_member(group_id));
create policy "Unshare own or as admin" on public.group_shares for delete to authenticated using (
  user_id = (select auth.uid()) or public.is_group_admin(group_id));

revoke all on function public.is_group_member(uuid), public.is_group_owner(uuid), public.is_group_admin(uuid), public.set_member_role(uuid, uuid, text), public.are_friends(uuid), public.can_see_profile(uuid),
  public.ensure_profile(uuid), public.new_handle(text), public.set_handle(text), public.sync_profile(), public.request_friend(text), public.respond_friend(uuid, boolean),
  public.create_reading_group(text), public.add_group_member(uuid, uuid), public.share_paper(uuid, text, text[], jsonb), public.drop_member_shares() from public, anon, authenticated;
-- Then allow only what the app calls (helpers used inside policies included).
grant execute on function public.is_group_member(uuid), public.is_group_owner(uuid), public.is_group_admin(uuid), public.set_member_role(uuid, uuid, text), public.are_friends(uuid), public.can_see_profile(uuid),
  public.sync_profile(), public.set_handle(text), public.request_friend(text), public.respond_friend(uuid, boolean),
  public.create_reading_group(text), public.add_group_member(uuid, uuid), public.share_paper(uuid, text, text[], jsonb) to authenticated;

drop policy if exists "Members see project" on public.shared_projects;
drop policy if exists "Owner deletes project" on public.shared_projects;
create policy "Members see project" on public.shared_projects for select to authenticated using (public.is_project_member(id));
create policy "Owner deletes project" on public.shared_projects for delete to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "Members see project members" on public.project_members;
drop policy if exists "Leave or remove project members" on public.project_members;
create policy "Members see project members" on public.project_members for select to authenticated using (public.is_project_member(project_id));
-- Members may leave; the owner removes others (and deletes the project instead of leaving).
create policy "Leave or remove project members" on public.project_members for delete to authenticated using (
  case when public.is_project_owner(project_id) then user_id <> (select auth.uid()) else user_id = (select auth.uid()) end);
revoke all on function public.is_project_member(uuid), public.is_project_owner(uuid), public.create_shared_project(jsonb),
  public.save_shared_project(uuid, jsonb, integer), public.add_project_member(uuid, uuid), public.remove_friend(uuid) from public, anon, authenticated;
grant execute on function public.is_project_member(uuid), public.is_project_owner(uuid), public.create_shared_project(jsonb),
  public.save_shared_project(uuid, jsonb, integer), public.add_project_member(uuid, uuid), public.remove_friend(uuid) to authenticated;

-- Annotated PDFs shared into a group: members can create a signed link for them (the owner's own
-- read policy in schema.sql still applies). Access ends when the share, or membership, does.
create or replace function public.can_read_shared_pdf(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_shares s
    join public.reading_group_members m on m.group_id = s.group_id and m.user_id = auth.uid()
    where s.paper->'pdf'->>'path' = object_name);
$$;
revoke all on function public.can_read_shared_pdf(text) from public, anon, authenticated;
grant execute on function public.can_read_shared_pdf(text) to authenticated;
drop policy if exists "Group members read shared PDFs" on storage.objects;
create policy "Group members read shared PDFs" on storage.objects for select to authenticated
  using (bucket_id = 'papers' and public.can_read_shared_pdf(name));

-- ===== Email invites =====
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  inviter uuid not null references auth.users(id) on delete cascade,
  email text not null check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  kind text not null check (kind in ('friend', 'group', 'project')),
  target uuid,
  target_name text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  emailed_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  cancelled_at timestamptz,
  check ((kind = 'friend') = (target is null))
);
create index if not exists invites_inviter on public.invites (inviter, created_at);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;
drop policy if exists "Inviters see own invites" on public.invites;
create policy "Inviters see own invites" on public.invites for select to authenticated using (inviter = (select auth.uid()));

-- Creates (or reuses) an invite. Group invites need the caller to be a group admin; project invites, the owner.
create or replace function public.create_invite(invite_email text, invite_kind text, invite_target uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); addr text := lower(btrim(coalesce(invite_email, ''))); label text := ''; found_invite public.invites;
begin
  if me is null then raise exception 'Sign in to invite people.'; end if;
  if addr !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(addr) > 254 then raise exception 'Enter a valid email address.'; end if;
  if addr = (select lower(email) from auth.users where id = me) then raise exception 'That is your own email.'; end if;
  if invite_kind = 'friend' then invite_target := null;
  elsif invite_kind = 'group' then
    if not public.is_group_admin(invite_target) then raise exception 'Only group admins can invite people to a group.'; end if;
    select name into label from public.reading_groups where id = invite_target;
  elsif invite_kind = 'project' then
    if not public.is_project_owner(invite_target) then raise exception 'Only the project owner can invite people to it.'; end if;
    select left(coalesce(data->>'title', 'a project'), 120) into label from public.shared_projects where id = invite_target;
  else raise exception 'Unknown invite type.'; end if;
  -- Reuse a live invite for the same person and place rather than making another.
  select * into found_invite from public.invites where inviter = me and email = addr and kind = invite_kind
    and target is not distinct from invite_target and accepted_at is null and cancelled_at is null and expires_at > now()
    order by created_at desc limit 1;
  if found_invite.id is null then
    if (select count(*) from public.invites where inviter = me and created_at > now() - interval '1 day') >= 20 then
      raise exception 'You have sent 20 invites today. Try again tomorrow.';
    end if;
    insert into public.invites (inviter, email, kind, target, target_name) values (me, addr, invite_kind, invite_target, coalesce(label, ''))
      returning * into found_invite;
  end if;
  return jsonb_build_object('id', found_invite.id, 'token', found_invite.token, 'email', found_invite.email, 'emailed_at', found_invite.emailed_at, 'expires_at', found_invite.expires_at);
end $$;

-- Cancelling keeps the row, so it still counts toward the daily limit.
create or replace function public.cancel_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.invites set cancelled_at = now() where id = invite_id and inviter = auth.uid() and accepted_at is null and cancelled_at is null;
  if not found then raise exception 'That invite can no longer be cancelled.'; end if;
end $$;

-- Accepts an invite for the signed-in account: makes the two people friends and, for group and
-- project invites, adds the invitee if the inviter is still allowed to.
create or replace function public.accept_invite(invite_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); my_email text; inv public.invites; masked text; joined boolean := false;
begin
  if me is null then raise exception 'Sign in to accept this invite.'; end if;
  select * into inv from public.invites where token = invite_token for update;
  if inv.id is null then raise exception 'This invite link is not valid.'; end if;
  if inv.cancelled_at is not null then raise exception 'This invite was cancelled.'; end if;
  if inv.accepted_at is not null then
    if inv.accepted_by = me then return jsonb_build_object('kind', inv.kind, 'target', inv.target, 'name', inv.target_name, 'already', true); end if;
    raise exception 'This invite has already been used.';
  end if;
  if inv.expires_at < now() then raise exception 'This invite has expired. Ask for a new one.'; end if;
  select lower(email) into my_email from auth.users where id = me;
  if my_email is distinct from inv.email then
    masked := left(inv.email, 1) || '***@' || split_part(inv.email, '@', 2);
    raise exception 'This invite was sent to %. Sign in with that Google account to accept it.', masked;
  end if;
  if inv.inviter = me then raise exception 'You can''t accept your own invite.'; end if;
  perform public.ensure_profile(me);
  perform public.ensure_profile(inv.inviter);
  -- Friendship: upgrade a waiting request in either direction, or create one.
  update public.friendships set status = 'accepted', accepted_at = coalesce(accepted_at, now())
    where (requester = inv.inviter and addressee = me) or (requester = me and addressee = inv.inviter);
  if not found then insert into public.friendships (requester, addressee, status, accepted_at) values (inv.inviter, me, 'accepted', now()); end if;
  -- Membership, only if the inviter still has the right to add people.
  if inv.kind = 'group' and exists (select 1 from public.reading_group_members where group_id = inv.target and user_id = inv.inviter and role = 'admin') then
    insert into public.reading_group_members (group_id, user_id) values (inv.target, me) on conflict do nothing; joined := true;
  elsif inv.kind = 'project' and exists (select 1 from public.shared_projects where id = inv.target and owner_id = inv.inviter) then
    insert into public.project_members (project_id, user_id) values (inv.target, me) on conflict do nothing; joined := true;
  end if;
  update public.invites set accepted_at = now(), accepted_by = me where id = inv.id;
  return jsonb_build_object('kind', inv.kind, 'target', inv.target, 'name', inv.target_name, 'joined', joined or inv.kind = 'friend',
    'inviter', (select coalesce(nullif(display_name, ''), handle) from public.profiles where id = inv.inviter));
end $$;

revoke all on function public.create_invite(text, text, uuid), public.cancel_invite(uuid), public.accept_invite(text) from public, anon, authenticated;
grant execute on function public.create_invite(text, text, uuid), public.cancel_invite(uuid), public.accept_invite(text) to authenticated;

-- ===== Group meeting time (optional) =====
alter table public.reading_groups add column if not exists meeting jsonb;

-- Admins set or clear the meeting. Only known fields are stored, each checked here.
create or replace function public.set_group_meeting(target uuid, meeting jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare clean jsonb; rep text; tm text; tz text; dur int; link text; note text;
begin
  if not public.is_group_admin(target) then raise exception 'Only group admins can set the meeting time.'; end if;
  if meeting is null or meeting = 'null'::jsonb then
    update public.reading_groups set meeting = null where id = target; return null;
  end if;
  rep := meeting->>'repeat'; tm := meeting->>'time'; tz := meeting->>'tz';
  dur := coalesce((meeting->>'duration')::int, 60);
  link := btrim(coalesce(meeting->>'link', '')); note := left(btrim(coalesce(meeting->>'note', '')), 200);
  if rep not in ('weekly', 'once') then raise exception 'Choose weekly or one-time.'; end if;
  if tm !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Choose a start time.'; end if;
  if tz is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = tz) then raise exception 'Choose a valid time zone.'; end if;
  if dur < 15 or dur > 480 then raise exception 'Meetings last 15 minutes to 8 hours.'; end if;
  if link <> '' and (link !~* '^https?://[^[:space:]]+$' or char_length(link) > 500) then raise exception 'The meeting link must start with http:// or https://.'; end if;
  clean := jsonb_build_object('repeat', rep, 'time', tm, 'tz', tz, 'duration', dur, 'link', link, 'note', note);
  if rep = 'weekly' then
    if (meeting->>'weekday') is null or (meeting->>'weekday')::int not between 0 and 6 then raise exception 'Choose a day of the week.'; end if;
    clean := clean || jsonb_build_object('weekday', (meeting->>'weekday')::int);
  else
    if coalesce(meeting->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Choose a date.'; end if;
    begin perform (meeting->>'date')::date; exception when others then raise exception 'Choose a real date.'; end;
    clean := clean || jsonb_build_object('date', meeting->>'date');
  end if;
  update public.reading_groups set meeting = clean where id = target;
  return clean;
end $$;
revoke all on function public.set_group_meeting(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_group_meeting(uuid, jsonb) to authenticated;

-- ===== Paper versions in shared projects (like group_shares) =====
create table if not exists public.project_shares (
  project_id uuid not null references public.shared_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tile_id uuid not null,
  paper_id text not null check (char_length(paper_id) between 1 and 100),
  paper_keys text[] not null check (cardinality(paper_keys) between 1 and 3),
  paper jsonb not null check (jsonb_typeof(paper) = 'object' and pg_column_size(paper) < 32000),
  shared_at timestamptz not null default now(),
  primary key (project_id, user_id, tile_id)
);
create index if not exists project_shares_tile on public.project_shares (project_id, tile_id);
create index if not exists project_shares_pdf on public.project_shares ((paper->'pdf'->>'path'));
alter table public.project_shares enable row level security;
revoke all on public.project_shares from anon, authenticated;
grant select, delete on public.project_shares to authenticated;
drop policy if exists "Members see project shares" on public.project_shares;
drop policy if exists "Unshare own or as project owner" on public.project_shares;
create policy "Members see project shares" on public.project_shares for select to authenticated using (public.is_project_member(project_id));
create policy "Unshare own or as project owner" on public.project_shares for delete to authenticated using (
  user_id = (select auth.uid()) or public.is_project_owner(project_id));

-- Adds (or refreshes) my version of a paper in a shared project. Same rules as share_paper for groups.
create or replace function public.share_to_project(target uuid, library_paper_id text, keys text[], snapshot jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tile uuid; sharers int;
begin
  if me is null then raise exception 'Sign in to add papers.'; end if;
  if not public.is_project_member(target) then raise exception 'You are not a member of this project.'; end if;
  keys := array(select distinct k from unnest(keys) k where char_length(k) between 5 and 300);
  if cardinality(keys) = 0 then raise exception 'Add a DOI, arXiv link, or a longer title before adding this paper.'; end if;
  if snapshot ? 'pdf' and coalesce(snapshot->'pdf'->>'path', '') not like me::text || '/%' then
    raise exception 'You can only share your own annotated PDF.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project:' || target::text, 0));
  select s.tile_id into tile from public.project_shares s
    where s.project_id = target and s.user_id <> me and s.paper_keys && keys order by s.shared_at limit 1;
  delete from public.project_shares s where s.project_id = target and s.user_id = me and (s.paper_id = library_paper_id or s.paper_keys && keys);
  if tile is null then tile := gen_random_uuid(); end if;
  select count(distinct s.user_id) into sharers from public.project_shares s where s.project_id = target and s.tile_id = tile;
  if sharers >= 10 then raise exception 'Already added by 10 people in this project, the most one paper can have.'; end if;
  insert into public.project_shares (project_id, user_id, tile_id, paper_id, paper_keys, paper) values (target, me, tile, library_paper_id, keys, snapshot);
  return tile;
end $$;
revoke all on function public.share_to_project(uuid, text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.share_to_project(uuid, text, text[], jsonb) to authenticated;

-- Leaving or being removed from a project takes your versions out of it.
create or replace function public.drop_project_member_shares() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.project_shares where project_id = old.project_id and user_id = old.user_id;
  return old;
end $$;
revoke all on function public.drop_project_member_shares() from public, anon, authenticated;
drop trigger if exists drop_project_member_shares on public.project_members;
create trigger drop_project_member_shares after delete on public.project_members for each row execute function public.drop_project_member_shares();

-- Shared PDFs are readable from group shares (above) and from project versions.
create or replace function public.can_read_shared_pdf(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_shares s
      join public.reading_group_members m on m.group_id = s.group_id and m.user_id = auth.uid()
      where s.paper->'pdf'->>'path' = object_name)
    or exists (select 1 from public.project_shares s
      join public.project_members m on m.project_id = s.project_id and m.user_id = auth.uid()
      where s.paper->'pdf'->>'path' = object_name);
$$;

-- ===== Friend profiles and people search =====
-- Friends can see a reading summary of each other's library: counts, months with papers read, and
-- top topics. Never titles, notes, or PDFs. Anyone can hide theirs (stats_hidden). It is computed
-- here, on request, and only for friends; profiles stay limited to name, photo, and user ID.
alter table public.profiles add column if not exists stats_hidden boolean not null default false;

create or replace function public.friend_profile(other uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); hidden boolean; since timestamptz; papers jsonb;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if other is null or (other <> me and not public.are_friends(other)) then raise exception 'Only friends can see each other''s reading profile.'; end if;
  select p.stats_hidden into hidden from public.profiles p where p.id = other;
  select coalesce(f.accepted_at, f.created_at) into since from public.friendships f
    where f.status = 'accepted' and ((f.requester = me and f.addressee = other) or (f.requester = other and f.addressee = me));
  if coalesce(hidden, false) and other <> me then
    return jsonb_build_object('hidden', true, 'since', since);
  end if;
  -- Example papers (sample = true) don't count.
  select coalesce(jsonb_agg(e), '[]'::jsonb) into papers
    from public.libraries l, jsonb_array_elements(l.data->'papers') e
    where l.user_id = other and jsonb_typeof(e) = 'object' and coalesce(e->>'sample', '') <> 'true';
  return jsonb_build_object(
    'hidden', coalesce(hidden, false),
    'since', since,
    'papers', jsonb_array_length(papers),
    'read', (select count(*) from jsonb_array_elements(papers) e where e->>'status' = 'Read'),
    'reading', (select count(*) from jsonb_array_elements(papers) e where e->>'status' = 'Reading'),
    'to_read', (select count(*) from jsonb_array_elements(papers) e where e->>'status' = 'To read'),
    'with_pdf', (select count(*) from jsonb_array_elements(papers) e where jsonb_typeof(e->'file') = 'object'),
    'with_takeaway', (select count(*) from jsonb_array_elements(papers) e where e->>'status' = 'Read' and btrim(coalesce(e->>'takeaway', '')) <> ''),
    'first_added', (select min(left(e->>'addedAt', 10)) from jsonb_array_elements(papers) e where e->>'addedAt' ~ '^\d{4}-\d{2}-\d{2}'),
    'last_read', (select max(left(e->>'completedAt', 10)) from jsonb_array_elements(papers) e where e->>'status' = 'Read' and e->>'completedAt' ~ '^\d{4}-\d{2}-\d{2}'),
    'read_months', (select coalesce(jsonb_object_agg(m, n), '{}'::jsonb) from (
        select left(e->>'completedAt', 7) m, count(*) n from jsonb_array_elements(papers) e
        where e->>'status' = 'Read' and e->>'completedAt' ~ '^\d{4}-\d{2}' group by 1 order by 1 desc limit 36) x),
    'topics', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'papers', n, 'read', r) order by n desc, r desc, name), '[]'::jsonb) from (
        -- A paper counts once per topic, even if tagged "Memory" and "memory"; the first spelling seen names it.
        select left((array_agg(y.tag order by y.pos))[1], 60) name, count(distinct y.pos) n, count(distinct y.pos) filter (where y.done) r
        from (select a.pos, btrim(t) tag, a.e->>'status' = 'Read' done
              from jsonb_array_elements(papers) with ordinality a(e, pos),
                   jsonb_array_elements_text(case when jsonb_typeof(a.e->'groups') = 'array' then a.e->'groups' else '[]'::jsonb end) t
              where btrim(t) <> '') y
        group by lower(y.tag) order by 2 desc, 3 desc, 1 limit 8) x));
end $$;

-- Show or hide my reading summary from friends.
create or replace function public.set_stats_hidden(hide boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform public.ensure_profile(auth.uid());
  update public.profiles set stats_hidden = coalesce(hide, false), updated_at = now() where id = auth.uid();
end $$;

-- Find people to add, by user ID or name, as you type (like GitHub's user search). Returns name,
-- photo, and user ID only, never emails; an email is still matched only in full by request_friend.
create or replace function public.search_profiles(query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); q text := left(lower(ltrim(btrim(coalesce(query, '')), '@')), 60); pat text;
begin
  if me is null then raise exception 'Sign in to search for people.'; end if;
  if char_length(q) < 2 or position('@' in q) > 0 then return '[]'::jsonb; end if;
  -- User IDs contain underscores: match them literally, not as LIKE wildcards.
  pat := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'handle', r.handle, 'display_name', r.display_name, 'avatar_url', r.avatar_url, 'relation', r.relation) order by r.rank, r.handle)
    from (select p.id, p.handle, p.display_name, p.avatar_url,
            case when p.handle = q then 0 when p.handle like pat || '%' then 1 when lower(p.display_name) like pat || '%' then 2 else 3 end rank,
            (select case when f.status = 'accepted' then 'friend' when f.requester = me then 'sent' else 'received' end from public.friendships f
              where (f.requester = me and f.addressee = p.id) or (f.requester = p.id and f.addressee = me)) relation
          from public.profiles p
          where p.id <> me and (p.handle like pat || '%' or lower(p.display_name) like pat || '%' or lower(p.display_name) like '% ' || pat || '%')
          order by rank, p.handle limit 8) r), '[]'::jsonb);
end $$;

revoke all on function public.friend_profile(uuid), public.set_stats_hidden(boolean), public.search_profiles(text) from public, anon, authenticated;
grant execute on function public.friend_profile(uuid), public.set_stats_hidden(boolean), public.search_profiles(text) to authenticated;
