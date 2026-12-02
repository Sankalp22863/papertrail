#!/usr/bin/env bash
# Checks the Supabase row-level security rules in supabase/*.sql against a throwaway
# local Postgres, with stand-ins for Supabase's anon/authenticated roles and auth.uid().
# Usage: tests/sql/rls-check.sh   (needs initdb/pg_ctl/psql on PATH, e.g. brew install postgresql@15)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; DIR="$(mktemp -d)"; PORT=${PGPORT_TEST:-55433}
cleanup() { pg_ctl -D "$DIR/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }; trap cleanup EXIT
initdb -D "$DIR/pg" -U postgres -A trust >/dev/null
pg_ctl -D "$DIR/pg" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1" -l "$DIR/log" -w start >/dev/null
P() { psql -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
A=aaaaaaaa-0000-0000-0000-000000000001; B=bbbbbbbb-0000-0000-0000-000000000002; C=cccccccc-0000-0000-0000-000000000003
U() { printf '00000000-0000-4000-8000-%012d' "$1"; }
P <<SQL
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid \$\$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create schema storage; create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id serial, bucket_id text, name text); alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant select on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql as \$\$ select string_to_array(name,'/') \$\$;
grant usage on schema public to anon, authenticated;
-- Like Supabase: new public tables are granted to anon/authenticated, so RLS must do the work.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
insert into auth.users(id,email,raw_user_meta_data) values ('$A','a@example.test','{"full_name":"Ada A","avatar_url":"https://img.example/a.png"}'),('$B','b@example.test','{}'),('$C','c@example.test','{}');
$(for i in $(seq 3 12); do echo "insert into auth.users(id,email) values ('$(U $i)','u$i@example.test');"; done)
SQL
P -f "$ROOT/supabase/schema.sql" >/dev/null 2>&1
P -f "$ROOT/supabase/ratings.sql" >/dev/null 2>&1; P -f "$ROOT/supabase/ratings.sql" >/dev/null 2>&1  # must be re-runnable
PGOPTIONS="-c client_min_messages=warning" P -f "$ROOT/supabase/groups.sql" >/dev/null; PGOPTIONS="-c client_min_messages=warning" P -f "$ROOT/supabase/groups.sql" >/dev/null  # must load cleanly, twice
fails=0
check() { # role uid expectation(ok|error|<value>) description sql
  local out; out=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role $1; select set_config('request.jwt.claim.sub','$2',false); $5" 2>&1 || true)
  if grep -q '^ERROR' <<<"$out"; then out=$(grep '^ERROR' <<<"$out" | head -1); else out=$(tail -1 <<<"$out"); fi
  local ok=0
  case "$3" in error) [[ "$out" == ERROR* ]] && ok=1;; ok) [[ "$out" != ERROR* ]] && ok=1;; *) [[ "$out" == "$3" ]] && ok=1;; esac
  if [[ $ok == 1 ]]; then echo "ok    $4${out:+$([[ "$out" == ERROR* ]] && echo "  ($out)")}"; else echo "FAIL  $4  (got: $out)"; fails=$((fails+1)); fi; }
K="doi:10.1145/example"
check authenticated $A ok    "A rates a paper 5 stars for Memory"      "insert into public.paper_ratings(user_id,paper_key,category,stars) values ('$A','$K','Memory',5);"
check authenticated $B ok    "B rates the same paper 2 stars (memory)" "insert into public.paper_ratings(user_id,paper_key,category,stars) values ('$B','$K','memory',2);"
check authenticated $A error "A cannot rate as B"                      "insert into public.paper_ratings(user_id,paper_key,category,stars) values ('$B','$K','Compilers',4);"
check authenticated $A error "stars outside 1-5 are rejected"          "insert into public.paper_ratings(user_id,paper_key,category,stars) values ('$A','$K','Compilers',6);"
check anon ""          error "logged-out visitors cannot rate"         "insert into public.paper_ratings(user_id,paper_key,category,stars) values ('$A','$K','X',3);"
check anon ""          error "logged-out visitors cannot read raw ratings" "select count(*) from public.paper_ratings;"
check authenticated $B 1     "B sees only own raw ratings"             "select count(*) from public.paper_ratings;"
check anon ""          "3.5|2" "logged-out visitors read the average (case-insensitive topic)" "select avg_stars||'|'||ratings from public.paper_rating_summary where paper_key='$K';"
check authenticated $B 0     "B cannot change A's rating"              "with u as (update public.paper_ratings set stars=1 where user_id='$A' returning 1) select count(*) from u;"
check authenticated $B 0     "B cannot delete A's rating"              "with d as (delete from public.paper_ratings where user_id='$A' returning 1) select count(*) from d;"
check anon ""          error "the summary exposes no user ids"         "select user_id from public.paper_rating_summary;"
check authenticated $A 1     "A removes own rating"                    "with d as (delete from public.paper_ratings where user_id='$A' returning 1) select count(*) from d;"
check anon ""          "2.0|1" "average updates after removal"         "select avg_stars||'|'||ratings from public.paper_rating_summary where paper_key='$K';"
check anon ""          error "logged-out visitors cannot read private libraries" "select count(*) from public.libraries;"
check authenticated $A ok    "A saves a private library"               "insert into public.libraries(user_id,data) values ('$A','{\"papers\":[],\"goals\":[]}');"
check authenticated $B 0     "B cannot read A's private library"       "select count(*) from public.libraries;"
# Friends, groups, and shared papers (supabase/groups.sql).
check authenticated $A ok    "A creates a profile from the sign-in provider" "select public.sync_profile();"
check authenticated $A "Ada A" "the profile name comes from the provider, not the client" "select display_name from public.profiles where id='$A';"
check anon ""          error "logged-out visitors cannot read profiles"  "select count(*) from public.profiles;"
check authenticated $C 1     "C sees only own profile while unconnected" "select count(*) from public.profiles;"
check authenticated $A error "unknown emails are reported"               "select public.request_friend('nobody@example.test');"
check authenticated $A error "clients cannot rewrite anyone's profile"  "select public.ensure_profile('$B');"
check authenticated $A error "you cannot befriend yourself"              "select public.request_friend('A@example.test');"
check authenticated $A "reader_" "too-short email names get a reader_ ID" "select left(handle,7) from public.profiles where id='$A';"
check authenticated $A 1     "accounts that never signed in got an ID too" "set role postgres; select count(*) from public.profiles where id='$(U 12)' and handle ~ '^u12_[0-9]{4}$';"
check authenticated $A ada_l "A picks a custom user ID (@ and case ignored)" "select public.set_handle(' @Ada_L ');"
check authenticated $C error "IDs are unique"                            "select public.set_handle('ada_l');"
check authenticated $C error "IDs must be 3-20 safe characters"          "select public.set_handle('no spaces!');"
check authenticated $A error "clients cannot write profiles directly"    "update public.profiles set handle='hijack' where id='$A';"
check authenticated $C ok    "C picks a user ID"                         "select public.set_handle('cee');"
check authenticated $A error "unknown user IDs are reported"             "select public.request_friend('nobody_here');"
check authenticated $C pending "C sends A a request by user ID"          "select public.request_friend('@ada_l');"
check authenticated $C 1     "C sees A's profile after requesting" "select count(*) from public.profiles where id='$A';"
check authenticated $A ok    "A declines C"                              "select public.respond_friend('$C',false);"
check authenticated $A pending "A sends B a friend request by email"     "select public.request_friend('B@Example.test');"
check authenticated $A error "clients cannot write friendships directly" "insert into public.friendships(requester,addressee,status) values ('$A','$C','accepted');"
check authenticated $B 2     "B sees A's profile after the request"      "select count(*) from public.profiles;"
G=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$A',false); select public.create_reading_group('Memory club');" | tail -1)
check authenticated $A error "A cannot add B before B accepts"           "select public.add_group_member('$G','$B');"
check authenticated $A error "the requester cannot accept for B"         "select public.respond_friend('$B',true);"
check authenticated $B ok    "B accepts the request"                     "select public.respond_friend('$A',true);"
check authenticated $B error "members cannot add people"               "select public.add_group_member('$G','$C');"
check authenticated $A ok    "A adds friend B to the group"              "select public.add_group_member('$G','$B');"
check authenticated $A error "A cannot add C, who is not a friend"       "select public.add_group_member('$G','$C');"
check authenticated $C f     "C cannot ask whether A and B are friends" "select public.are_friends('$B');"
check authenticated $A error "A cannot unfriend B while both are in a group" "select public.remove_friend('$B');"
check authenticated $A error "clients cannot delete friendships directly" "delete from public.friendships;"
check authenticated $B 1     "B sees the group"                          "select count(*) from public.reading_groups;"
check authenticated $C 0     "non-member C cannot see the group"         "select count(*) from public.reading_groups;"
check authenticated $A ok    "A shares a paper (DOI + title keys)"       "select public.share_paper('$G','p1',array['doi:10.1/x','title:efficient memory systems'],'{\"title\":\"Efficient Memory Systems\"}');"
check authenticated $B ok    "B shares the same paper by title only"     "select public.share_paper('$G','bp',array['title:efficient memory systems'],'{\"title\":\"Efficient memory systems\"}');"
# Annotated PDFs: shared only by their owner, readable only by members while shared.
P -c "insert into storage.objects(bucket_id,name) values ('papers','$A/annotated.pdf'),('papers','$A/other.pdf'),('papers','$B/mine.pdf');" >/dev/null
check authenticated $B 0     "B cannot read A's PDF before it is shared" "select count(*) from storage.objects where name='$A/annotated.pdf';"
check authenticated $A error "nobody can share someone else's PDF"      "select public.share_paper('$G','p1',array['doi:10.1/x'],'{\"title\":\"x\",\"pdf\":{\"path\":\"$B/mine.pdf\"}}');"
check authenticated $A ok    "A shares the paper with notes and PDF"     "select public.share_paper('$G','p1',array['doi:10.1/x','title:efficient memory systems'],'{\"title\":\"Efficient Memory Systems\",\"notes\":\"my notes\",\"pdf\":{\"path\":\"$A/annotated.pdf\"}}');"
check authenticated $B 1     "member B can now read A's shared PDF"      "select count(*) from storage.objects where name='$A/annotated.pdf';"
check authenticated $C 0     "non-member C still cannot"                 "select count(*) from storage.objects where name='$A/annotated.pdf';"
check authenticated $B 0     "A's unshared files stay private"           "select count(*) from storage.objects where name='$A/other.pdf';"
check authenticated $B "1|2" "mismatched keys land on one tile"          "select count(distinct tile_id)||'|'||count(*) from public.group_shares;"
check authenticated $A ok    "A re-shares after editing"                 "select public.share_paper('$G','p1',array['doi:10.1/x','title:efficient memory systems'],'{\"title\":\"Edited\"}');"
check authenticated $B 0     "re-sharing without the PDF ends B's access" "select count(*) from storage.objects where name='$A/annotated.pdf';"
check authenticated $A "1|2" "a re-share replaces, never duplicates"     "select count(distinct tile_id)||'|'||count(*) from public.group_shares;"
check authenticated $C 0     "non-member C cannot read shares"           "select count(*) from public.group_shares;"
check authenticated $C error "non-member C cannot share into the group"  "select public.share_paper('$G','c1',array['title:efficient memory systems'],'{}');"
check authenticated $A error "clients cannot insert shares directly"     "insert into public.group_shares(group_id,user_id,tile_id,paper_id,paper_keys,paper) values ('$G','$A',gen_random_uuid(),'z',array['title:zzzzzz'],'{}');"
check authenticated $B 0     "B cannot unshare A's paper"                "with d as (delete from public.group_shares where user_id='$A' returning 1) select count(*) from d;"
check authenticated $B 0     "B cannot remove the owner"                 "with d as (delete from public.reading_group_members where user_id='$A' returning 1) select count(*) from d;"
check authenticated $A 0     "the owner cannot leave (deletes instead)"  "with d as (delete from public.reading_group_members where user_id='$A' returning 1) select count(*) from d;"
check authenticated $B 0     "B cannot delete A's group"                 "with d as (delete from public.reading_groups returning 1) select count(*) from d;"
# Eight more friends join and share the same paper: 10 sharers in total.
for i in $(seq 3 10); do P -c "insert into public.friendships values ('$A','$(U $i)','accepted');"
  check authenticated $A ok "A adds friend u$i" "select public.add_group_member('$G','$(U $i)');" >/dev/null
  check authenticated "$(U $i)" ok "u$i shares the paper" "select public.share_paper('$G','x$i',array['doi:10.1/x'],'{}');"; done
check authenticated $A 10    "the tile now has 10 sharers"               "select count(distinct user_id) from public.group_shares;"
check authenticated $A ok    "an existing sharer can still re-share"     "select public.share_paper('$G','p1',array['doi:10.1/x'],'{\"title\":\"Again\"}');"
P -c "insert into public.friendships values ('$A','$(U 11)','accepted');"
check authenticated $A ok    "A adds friend u11"                         "select public.add_group_member('$G','$(U 11)');"
check authenticated "$(U 11)" error "an 11th person cannot share the same paper" "select public.share_paper('$G','y',array['title:efficient memory systems'],'{}');"
check authenticated "$(U 11)" ok "u11 can still share a different paper" "select public.share_paper('$G','y2',array['title:another paper entirely'],'{}');"
# Roles: B is a member; admins manage people.
check authenticated $A admin "the creator is an admin"                  "select role from public.reading_group_members where user_id='$A';"
check authenticated $B member "people join as members"                  "select role from public.reading_group_members where user_id='$B';"
check authenticated $B 0     "members cannot remove people"             "with d as (delete from public.reading_group_members where user_id='$(U 4)' returning 1) select count(*) from d;"
check authenticated $B error "members cannot promote themselves"        "select public.set_member_role('$G','$B','admin');"
check authenticated $B 0     "members cannot take down others' papers"  "with d as (delete from public.group_shares where user_id='$(U 4)' returning 1) select count(*) from d;"
check authenticated $A error "clients cannot change roles directly"     "update public.reading_group_members set role='admin' where user_id='$B';"
check authenticated $A ok    "the owner makes B an admin"               "select public.set_member_role('$G','$B','admin');"
check authenticated $B ok    "admin B promotes u5"                      "select public.set_member_role('$G','$(U 5)','admin');"
check authenticated $B error "admin B cannot demote admin u5"           "select public.set_member_role('$G','$(U 5)','member');"
check authenticated $B error "nobody can demote the owner"              "select public.set_member_role('$G','$A','member');"
check authenticated $B 0     "admin B cannot remove the owner"          "with d as (delete from public.reading_group_members where user_id='$A' returning 1) select count(*) from d;"
check authenticated $B 0     "admin B cannot remove admin u5"           "with d as (delete from public.reading_group_members where user_id='$(U 5)' returning 1) select count(*) from d;"
check authenticated $B 1     "admin B takes down u6's paper"            "with d as (delete from public.group_shares where user_id='$(U 6)' returning 1) select count(*) from d;"
check authenticated $B 1     "admin B removes member u4"                "with d as (delete from public.reading_group_members where user_id='$(U 4)' returning 1) select count(*) from d;"
check authenticated $B error "admin B can add only B's own friends"   "select public.add_group_member('$G','$C');"
check authenticated $A ok    "the owner demotes u5"                     "select public.set_member_role('$G','$(U 5)','member');"
check authenticated $A 1     "the owner removes admin B"                "with d as (delete from public.reading_group_members where user_id='$B' returning 1) select count(*) from d;"
check authenticated $B 0     "removed B no longer sees the group"       "select count(*) from public.reading_groups;"
check authenticated $B 0     "B unshares own paper (already gone with B)"                      "with d as (delete from public.group_shares where user_id='$B' returning 1) select count(*) from d;"
check authenticated "$(U 3)" 1 "u3 leaves the group"                     "with d as (delete from public.reading_group_members where user_id='$(U 3)' returning 1) select count(*) from d;"
check authenticated $A 0     "leaving removes u3's shares"               "select count(*) from public.group_shares where user_id='$(U 3)';"
PGOPTIONS="-c client_min_messages=warning" psql -h 127.0.0.1 -p "$PORT" -U postgres -qc "insert into public.friendships values ('$A','$C','pending');"
check authenticated $C ok    "a waiting request can be declined"         "select public.remove_friend('$A');"
# Shared projects (B was removed from the group above but is still A's friend).
PJ=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$A',false); select public.create_shared_project('{\"title\":\"CIM study\"}');" | tail -1)
check authenticated $A 1     "A owns the new shared project"            "select count(*) from public.shared_projects where id='$PJ' and owner_id='$A' and version=1;"
check authenticated $B 0     "B cannot see it before being added"       "select count(*) from public.shared_projects;"
check authenticated $B error "B cannot save it either"                  "select public.save_shared_project('$PJ','{}',1);"
check authenticated $A error "A cannot add C, who is not a friend"      "select public.add_project_member('$PJ','$C');"
check authenticated $A ok    "A adds friend B"                          "select public.add_project_member('$PJ','$B');"
check authenticated $B error "members cannot add people"                "select public.add_project_member('$PJ','$(U 7)');"
check authenticated $B 2     "B saves an edit (version 2)"              "select public.save_shared_project('$PJ','{\"title\":\"CIM study v2\"}',1);"
check authenticated $A refused "A's stale save is refused"            "select coalesce(public.save_shared_project('$PJ','{\"title\":\"stale\"}',1)::text,'refused');"
check authenticated $A "CIM study v2" "the newer edit survives"         "select data->>'title' from public.shared_projects;"
check authenticated $A error "clients cannot write projects directly"   "update public.shared_projects set data='{}';"
check authenticated $C 0     "outsiders see nothing"                    "select count(*) from public.shared_projects;"
check authenticated $B 1     "B sees A's profile through the project"   "select count(*) from public.profiles where id='$A';"
check authenticated $B 0     "B cannot delete A's project"              "with d as (delete from public.shared_projects returning 1) select count(*) from d;"
check authenticated $B 0     "B cannot remove the owner"                "with d as (delete from public.project_members where user_id='$A' returning 1) select count(*) from d;"
check authenticated $B 1     "B leaves the project"                     "with d as (delete from public.project_members where user_id='$B' returning 1) select count(*) from d;"
check authenticated $B 0     "after leaving, B sees nothing"            "select count(*) from public.shared_projects;"
check authenticated $A 1     "the owner deletes the project"            "with d as (delete from public.shared_projects returning 1) select count(*) from d;"
check authenticated $A 1     "the owner deletes the group"               "with d as (delete from public.reading_groups returning 1) select count(*) from d;"
check authenticated $A ok    "with no shared group left, A can unfriend u5" "select public.remove_friend('$(U 5)');"
check authenticated $B 0     "deleting the group removes every share"    "set role postgres; select count(*) from public.group_shares;"
check anon ""          error "logged-out visitors cannot call the share RPC" "select public.share_paper('$G','p',array['title:abcdefgh'],'{}');"
# Email invites.
G2=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$A',false); select public.create_reading_group('Invite club');" | tail -1)
PJ2=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$A',false); select public.create_shared_project('{\"title\":\"Invite project\"}');" | tail -1)
P -c "insert into public.reading_group_members(group_id,user_id) values ('$G2','$(U 8)');" >/dev/null
INV() { psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select (public.create_invite('$2','$3',$4))->>'token';" | tail -1; }
check authenticated $(U 8) error "a plain member cannot invite to the group"  "select public.create_invite('new@example.test','group','$G2');"
check authenticated $(U 8) error "a non-owner cannot invite to the project"   "select public.create_invite('new@example.test','project','$PJ2');"
check authenticated $A error "invites need a valid email"                     "select public.create_invite('not-an-email','friend');"
check authenticated $A error "you cannot invite yourself"                     "select public.create_invite('A@example.test','friend');"
T1=$(INV $A 'u12@example.test' group "'$G2'")
T1B=$(INV $A 'U12@Example.test' group "'$G2'")
check authenticated $A 1     "re-inviting the same person reuses the invite" "select count(*) from public.invites where email='u12@example.test' and kind='group';"
[[ "$T1" == "$T1B" ]] && echo "ok    the same link comes back" || { echo "FAIL  the same link comes back"; fails=$((fails+1)); }
check authenticated $B 0     "others cannot read invite tokens"               "select count(*) from public.invites;"
check authenticated $(U 11) error "the wrong account cannot accept"           "select public.accept_invite('$T1');"
check authenticated "$(U 12)" ok "the invited account accepts"                "select public.accept_invite('$T1');"
check authenticated "$(U 12)" member "accepting joins the group as a member"  "select role from public.reading_group_members where group_id='$G2' and user_id='$(U 12)';"
check authenticated "$(U 12)" accepted "accepting makes them friends"         "select status from public.friendships where (requester='$A' and addressee='$(U 12)') or (requester='$(U 12)' and addressee='$A');"
check authenticated "$(U 12)" ok "accepting twice is harmless"                "select public.accept_invite('$T1');"
check authenticated $C error "a used invite cannot be reused"                 "select public.accept_invite('$T1');"
T2=$(INV $A 'u12@example.test' project "'$PJ2'")
check authenticated "$(U 12)" ok "a project invite works too"                 "select public.accept_invite('$T2');"
check authenticated "$(U 12)" 1 "and adds them to the project"                "select count(*) from public.project_members where project_id='$PJ2' and user_id='$(U 12)';"
T3=$(INV $A 'c@example.test' friend null)
P -c "insert into public.friendships values ('$C','$A','pending') on conflict do nothing;" >/dev/null 2>&1 || true
check authenticated $A ok    "the inviter can cancel"                          "select public.cancel_invite((select id from public.invites where token='$T3'));"
check authenticated $C error "a cancelled invite is refused"                  "select public.accept_invite('$T3');"
T4=$(INV $A 'c@example.test' friend null)
P -c "update public.invites set expires_at=now()-interval '1 minute' where token='$T4';" >/dev/null
check authenticated $C error "an expired invite is refused"                   "select public.accept_invite('$T4');"
T5=$(INV $A 'c@example.test' friend null)
check authenticated $C ok    "a friend invite upgrades a waiting request"      "select public.accept_invite('$T5');"
check authenticated $C 1     "with exactly one friendship row"                 "set role postgres; select count(*) from public.friendships where (requester='$A' and addressee='$C') or (requester='$C' and addressee='$A');"
T6=$(INV $A 'u9@example.test' group "'$G2'")
P -c "update public.reading_group_members set role='member' where group_id='$G2' and user_id='$A';" >/dev/null
check authenticated "$(U 9)" false "a demoted inviter's invite adds nobody"       "select (public.accept_invite('$T6'))->>'joined';"
for i in $(seq 1 30); do psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$B',false); select public.create_invite('x$i@example.test','friend');" >/dev/null 2>&1 || true; done
check authenticated $B 20    "at most 20 invites a day"                        "set role postgres; select count(*) from public.invites where inviter='$B';"
check authenticated $B error "cancelling does not reset the limit"           "select public.cancel_invite((select id from public.invites where inviter='$B' limit 1)); select public.create_invite('y@example.test','friend');"
check anon ""          error "logged-out visitors cannot accept invites"      "select public.accept_invite('$T1');"
# Group meeting time.
check authenticated $(U 8) error "a plain member cannot set the meeting"   "select public.set_group_meeting('$G2','{\"repeat\":\"weekly\",\"weekday\":4,\"time\":\"16:00\",\"tz\":\"America/New_York\"}');"
P -c "update public.reading_group_members set role='admin' where group_id='$G2' and user_id='$A';" >/dev/null
check authenticated $A ok    "an admin sets a weekly meeting"             "select public.set_group_meeting('$G2','{\"repeat\":\"weekly\",\"weekday\":4,\"time\":\"16:00\",\"tz\":\"America/New_York\",\"duration\":60,\"link\":\"https://meet.example/x\",\"evil\":\"<script>\"}');"
check authenticated $(U 8) "16:00|60|" "members read it; unknown fields are dropped" "select (meeting->>'time')||'|'||(meeting->>'duration')||'|'||coalesce(meeting->>'evil','') from public.reading_groups where id='$G2';"
check authenticated $A error "an unknown time zone is refused"            "select public.set_group_meeting('$G2','{\"repeat\":\"weekly\",\"weekday\":4,\"time\":\"16:00\",\"tz\":\"Mars/Olympus\"}');"
check authenticated $A error "an impossible time is refused"              "select public.set_group_meeting('$G2','{\"repeat\":\"weekly\",\"weekday\":4,\"time\":\"25:00\",\"tz\":\"UTC\"}');"
check authenticated $A error "a javascript: link is refused"              "select public.set_group_meeting('$G2','{\"repeat\":\"weekly\",\"weekday\":4,\"time\":\"16:00\",\"tz\":\"UTC\",\"link\":\"javascript:alert(1)\"}');"
check authenticated $A error "an impossible date is refused"              "select public.set_group_meeting('$G2','{\"repeat\":\"once\",\"date\":\"2026-02-31\",\"time\":\"16:00\",\"tz\":\"UTC\"}');"
check authenticated $A ok    "a one-time meeting works too"               "select public.set_group_meeting('$G2','{\"repeat\":\"once\",\"date\":\"2026-12-05\",\"time\":\"09:30\",\"tz\":\"Asia/Kolkata\",\"duration\":45}');"
check authenticated $A ok    "admins can clear it"                        "select public.set_group_meeting('$G2',null);"
check authenticated $A 0     "and it is gone"                             "select count(*) from public.reading_groups where id='$G2' and meeting is not null;"
check authenticated $A error "clients cannot write the meeting directly"  "update public.reading_groups set meeting='{}' where id='$G2';"
# Paper versions in shared projects.
PJ3=$(psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$A',false); select public.create_shared_project('{\"title\":\"Versions\"}');" | tail -1)
P -c "insert into public.project_members(project_id,user_id) values ('$PJ3','$B');" >/dev/null
P -c "insert into storage.objects(bucket_id,name) values ('papers','$A/proj.pdf');" >/dev/null
check authenticated $C error "outsiders cannot add papers to a project"     "select public.share_to_project('$PJ3','c',array['doi:10.1/v'],'{}');"
check authenticated $B error "members cannot share someone else's PDF"       "select public.share_to_project('$PJ3','b',array['doi:10.1/v'],'{\"pdf\":{\"path\":\"$A/proj.pdf\"}}');"
check authenticated $B 0     "B cannot read A's PDF before A shares it"      "select count(*) from storage.objects where name='$A/proj.pdf';"
check authenticated $A ok    "A adds a paper with notes and PDF"             "select public.share_to_project('$PJ3','a1',array['doi:10.1/v','title:versioned paper'],'{\"title\":\"Versioned paper\",\"notes\":\"A notes\",\"pdf\":{\"path\":\"$A/proj.pdf\"}}');"
check authenticated $B ok    "B adds the same paper (title only)"            "select public.share_to_project('$PJ3','b1',array['title:versioned paper'],'{\"title\":\"Versioned paper\",\"notes\":\"B notes\"}');"
check authenticated $B "1|2" "both versions sit on one tile"                 "select count(distinct tile_id)||'|'||count(*) from public.project_shares where project_id='$PJ3';"
check authenticated $B 1     "member B can read A's shared PDF"              "select count(*) from storage.objects where name='$A/proj.pdf';"
check authenticated $C 0     "outsiders see no project versions"             "select count(*) from public.project_shares;"
check authenticated $B 0     "B cannot remove A's version"                   "with d as (delete from public.project_shares where user_id='$A' returning 1) select count(*) from d;"
for i in 3 4 5 6 7 8 9 10 11; do P -c "insert into public.project_members(project_id,user_id) values ('$PJ3','$(U $i)');" >/dev/null; done
for i in 3 4 5 6 7 8 9 10; do psql -h 127.0.0.1 -p "$PORT" -U postgres -tAq -c "set role authenticated; select set_config('request.jwt.claim.sub','$(U $i)',false); select public.share_to_project('$PJ3','x$i',array['doi:10.1/v'],'{}');" >/dev/null; done
check authenticated $A 10    "ten people have added the paper"               "select count(distinct user_id) from public.project_shares where project_id='$PJ3';"
check authenticated "$(U 11)" error "an 11th version is refused"            "select public.share_to_project('$PJ3','y',array['doi:10.1/v'],'{}');"
check authenticated $A ok    "an existing member can still refresh theirs"   "select public.share_to_project('$PJ3','a1',array['doi:10.1/v'],'{\"title\":\"Versioned paper\"}');"
check authenticated $B 0     "re-sharing without the PDF ends B's access"    "select count(*) from storage.objects where name='$A/proj.pdf';"
check authenticated $B 1     "B leaves the project"                          "with d as (delete from public.project_members where project_id='$PJ3' and user_id='$B' returning 1) select count(*) from d;"
check authenticated $A 0     "leaving removes B's versions"                  "select count(*) from public.project_shares where user_id='$B';"
check authenticated $A 1     "the owner can take down a version"             "with d as (delete from public.project_shares where user_id='$(U 3)' returning 1) select count(*) from d;"
# Friend profiles: reading summaries for friends only, and people search.
LIB='{"papers":[{"id":"1","title":"SECRET TITLE","status":"Read","groups":["Memory"," memory "],"completedAt":"2026-11-03T00:00:00Z","addedAt":"2026-10-01","takeaway":"x"},{"id":"2","status":"To read","groups":["Compilers"]},{"id":"3","status":"Read","sample":true,"groups":["Memory"]}],"goals":[]}'
check authenticated $A 1     "A saves a library with papers"                 "with u as (update public.libraries set data='$LIB' where user_id='$A' returning 1) select count(*) from u;"
P -c "insert into public.friendships(requester,addressee,status,created_at) values ('$(U 9)','$(U 10)','accepted','2024-01-02T00:00:00Z');" >/dev/null
PGOPTIONS="-c client_min_messages=warning" P -f "$ROOT/supabase/groups.sql" >/dev/null  # re-run, as after an upgrade
check authenticated "$(U 9)" 2024-01-02 "re-running groups.sql dates older friendships by their request" "select to_char(accepted_at at time zone 'UTC','YYYY-MM-DD') from public.friendships where requester='$(U 9)' and addressee='$(U 10)';"
check authenticated $B 1     "accepting a request records when"              "select count(*) from public.friendships where requester='$A' and addressee='$B' and accepted_at is not null;"
check authenticated $B "2|1|0|1" "friend B sees A's counts (examples skipped)" "select (s->>'papers')||'|'||(s->>'read')||'|'||(s->>'reading')||'|'||(s->>'to_read') from (select public.friend_profile('$A') s) x;"
check authenticated $B "Memory|1|1" "a paper counts once per topic (case ignored)"          "select t->>'name'||'|'||(t->>'papers')||'|'||(t->>'read') from (select public.friend_profile('$A')->'topics'->0 t) x;"
check authenticated $B 1     "months read are counted"                       "select public.friend_profile('$A')->'read_months'->>'2026-11';"
check authenticated $B f     "no titles or notes leave the library"          "select public.friend_profile('$A')::text like '%SECRET%';"
check authenticated "$(U 5)" error "a project co-member who is not a friend cannot see A's reading profile"    "select public.friend_profile('$A');"
check anon ""          error "logged-out visitors cannot see reading profiles" "select public.friend_profile('$A');"
check authenticated "$(U 5)" error "clients cannot hide stats for others directly" "update public.profiles set stats_hidden=true where id='$A';"
check authenticated $A ok    "A hides their reading stats"                   "select public.set_stats_hidden(true);"
check authenticated $B "true|" "friends then see only that it is hidden"      "select (s->>'hidden')||'|'||coalesce(s->>'papers','') from (select public.friend_profile('$A') s) x;"
check authenticated $A 2     "A still sees their own numbers"                "select public.friend_profile('$A')->>'papers';"
check authenticated $A ok    "A shows them again"                            "select public.set_stats_hidden(false);"
check authenticated $C ada_l "C finds A by the start of the user ID"         "select public.search_profiles('@ADA')->0->>'handle';"
check authenticated $C 0     "underscores in a search are literal"           "select jsonb_array_length(public.search_profiles('ad_'));"
check authenticated $C 0     "one letter is too short to search"             "select jsonb_array_length(public.search_profiles('a'));"
check authenticated $C 0     "search never matches emails"                   "select jsonb_array_length(public.search_profiles('a@example'));"
check authenticated $C f     "search results carry no emails"                "select public.search_profiles('ada')::text like '%example.test%';"
check authenticated $B friend "search shows existing friends as friends"     "select public.search_profiles('ada_l')->0->>'relation';"
check authenticated $A 0     "search leaves yourself out"                    "select jsonb_array_length(public.search_profiles('ada_l'));"
check anon ""          error "logged-out visitors cannot search people"      "select public.search_profiles('ada');"
echo; [[ $fails == 0 ]] && echo "All RLS checks passed." || { echo "$fails RLS check(s) failed."; exit 1; }
