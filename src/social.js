// Friends and reading groups in Supabase (see supabase/groups.sql).
import {cloud} from './storage';
import {shareSnapshot, shareKeys, shareChanges, SHARE_ALL} from './social-core';

export const GROUPS_SETUP = 'Groups are not set up yet: run supabase/groups.sql once in your Supabase SQL editor.';
function friendly(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`;
  if (/42P01|42883|PGRST202|PGRST205|does not exist|could not find the (table|function)|schema cache/i.test(text)) return new Error(GROUPS_SETUP);
  return error instanceof Error ? error : new Error(error?.message || 'Groups request failed.');
}
const check = ({data, error}) => { if (error) throw friendly(error); return data; };
const list = value => Array.isArray(value) ? value : [];

/** Copies the signed-in account's name, email, and photo into its profile so friends can find it. */
export async function syncProfile() { check(await cloud.rpc('sync_profile')); }

/** Everything the groups page needs except the shared papers. Row-level security limits it to the viewer's circle. */
export async function loadSocial() {
  const [profiles, friendships, groups, members] = await Promise.all([
    cloud.from('profiles').select('id,email,display_name,avatar_url,handle'),
    cloud.from('friendships').select('requester,addressee,status,created_at'),
    cloud.from('reading_groups').select('id,name,owner_id,created_at,meeting').order('created_at'),
    cloud.from('reading_group_members').select('group_id,user_id,role,joined_at').order('joined_at'),
  ].map(p => p.then(check)));
  return {profiles: list(profiles), friendships: list(friendships), groups: list(groups), members: list(members)};
}
/** Sends a friend request to a user ID (ada_4821 or @ada_4821) or an email address. */
/** Friend requests waiting for me, newest first, with who sent them. */
export async function pendingRequests(me) {
  const rows = list(check(await cloud.from('friendships').select('requester,created_at').eq('addressee', me).eq('status', 'pending')));
  if (!rows.length) return [];
  const profiles = list(check(await cloud.from('profiles').select('id,email,display_name,avatar_url,handle').in('id', rows.map(r => r.requester))));
  return rows.map(r => ({key: `${r.requester}:${r.created_at}`, id: r.requester, at: r.created_at, profile: profiles.find(p => p.id === r.requester) || {id: r.requester}}))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
export async function requestFriend(target) { return check(await cloud.rpc('request_friend', {target})); }
/** Changes my user ID; returns the saved ID. */
export async function setHandle(wanted) { return check(await cloud.rpc('set_handle', {wanted})); }
export async function respondFriend(other, accept) { check(await cloud.rpc('respond_friend', {other, accept})); }
/** Unfriend someone. Refused while you share a group (the database names the group). */
export async function removeFriend(me, other) { check(await cloud.rpc('remove_friend', {other})); }
/** Take back a friend request I sent that is still waiting. */
export async function cancelRequest(me, other) { check(await cloud.rpc('remove_friend', {other})); }
export async function createGroup(name) { return check(await cloud.rpc('create_reading_group', {group_name: name})); }
export async function deleteGroup(id) { check(await cloud.from('reading_groups').delete().eq('id', id)); }
export async function addMember(groupId, userId) { check(await cloud.rpc('add_group_member', {target: groupId, friend: userId})); }
/** Admins promote members; only the owner demotes admins (enforced in the database). */
export async function setMemberRole(groupId, userId, role) { check(await cloud.rpc('set_member_role', {target: groupId, member: userId, new_role: role})); }
export async function removeMember(groupId, userId) { check(await cloud.from('reading_group_members').delete().eq('group_id', groupId).eq('user_id', userId)); }

const SHARE_COLUMNS = 'group_id,user_id,tile_id,paper_id,paper_keys,paper,shared_at';
export async function loadShares(groupId) { return list(check(await cloud.from('group_shares').select(SHARE_COLUMNS).eq('group_id', groupId))); }
/** Shares of this paper (or a matching one) across the viewer's groups. */
export async function sharesOf(paper) {
  const keys = shareKeys(paper);
  if (!keys.length) return [];
  // Quote each key: DOIs may contain commas, quotes, or braces that would break a bare array literal.
  const literal = `{${keys.map(k => `"${k.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;
  return list(check(await cloud.from('group_shares').select('group_id,user_id,tile_id,paper_id,include:paper->include').filter('paper_keys', 'ov', literal)));
}
/** Share (or re-share) a paper; `include` says whether notes and the annotated PDF go too. */
export async function sharePaper(groupId, paper, include = SHARE_ALL) {
  const keys = shareKeys(paper);
  if (!keys.length) throw new Error('Add a DOI, arXiv link, or a longer title before sharing this paper.');
  return check(await cloud.rpc('share_paper', {target: groupId, library_paper_id: String(paper.id), keys, snapshot: shareSnapshot(paper, include)}));
}
export async function unshare(groupId, userId, tileId) {
  check(await cloud.from('group_shares').delete().eq('group_id', groupId).eq('user_id', userId).eq('tile_id', tileId));
}
/** Keep my shared snapshots (in groups and shared projects) in step with my library: refresh edited papers, remove deleted ones. */
export async function syncShares(papers, user) {
  const mine = list(check(await cloud.from('group_shares').select('group_id,tile_id,paper_id,paper_keys,paper').eq('user_id', user.id)));
  const {remove, update} = shareChanges(mine, papers);
  for (const row of remove) await unshare(row.group_id, user.id, row.tile_id);
  for (const {row, paper, include} of update) await sharePaper(row.group_id, paper, include);
  let inProjects = [];
  try { inProjects = list(check(await cloud.from('project_shares').select('project_id,tile_id,paper_id,paper_keys,paper').eq('user_id', user.id))); }
  catch (e) { if (e.message !== GROUPS_SETUP) throw e; } // project versions not set up yet
  const projectChanges = shareChanges(inProjects, papers);
  for (const row of projectChanges.remove) await unshareFromProject(row.project_id, user.id, row.tile_id);
  for (const {row, paper, include} of projectChanges.update) await shareToProject(row.project_id, paper, include);
  return remove.length + update.length + projectChanges.remove.length + projectChanges.update.length;
}

// Shared projects (see supabase/groups.sql). A project's document is stored whole; saves carry the
// version they were based on, and a clash returns null so the caller can reload and re-apply.
const asProject = (row, members) => ({...row.data, id: row.id, shared: {ownerId: row.owner_id, version: row.version, updatedAt: row.updated_at, updatedBy: row.updated_by,
  members: members.filter(m => m.project_id === row.id).map(m => m.user_id)}});
export async function loadSharedProjects() {
  const [rows, members] = await Promise.all([
    cloud.from('shared_projects').select('id,owner_id,data,version,updated_at,updated_by').order('updated_at', {ascending: false}),
    cloud.from('project_members').select('project_id,user_id,added_at').order('added_at'),
  ].map(p => p.then(check)));
  // Paper keys of every member's version, so library cards can show project tags.
  let versions = [];
  try { versions = list(check(await cloud.from('project_shares').select('project_id,paper_keys'))); } catch { /* not set up yet */ }
  return list(rows).map(r => ({...asProject(r, list(members)), shareKeys: versions.filter(v => v.project_id === r.id).flatMap(v => v.paper_keys)}));
}
// Each member's own version of a paper in a shared project (see supabase/groups.sql, project_shares).
const VERSION_COLUMNS = 'project_id,user_id,tile_id,paper_id,paper_keys,paper,shared_at';
export async function loadProjectShares(projectId) { return list(check(await cloud.from('project_shares').select(VERSION_COLUMNS).eq('project_id', projectId))); }
export async function shareToProject(projectId, paper, include = SHARE_ALL) {
  const keys = shareKeys(paper);
  if (!keys.length) throw new Error('Add a DOI, arXiv link, or a longer title before adding this paper.');
  return check(await cloud.rpc('share_to_project', {target: projectId, library_paper_id: String(paper.id), keys, snapshot: shareSnapshot(paper, include)}));
}
export async function unshareFromProject(projectId, userId, tileId) {
  check(await cloud.from('project_shares').delete().eq('project_id', projectId).eq('user_id', userId).eq('tile_id', tileId));
}
export async function loadSharedProject(id) {
  const [rows, members] = await Promise.all([
    cloud.from('shared_projects').select('id,owner_id,data,version,updated_at,updated_by').eq('id', id),
    cloud.from('project_members').select('project_id,user_id,added_at').eq('project_id', id),
  ].map(p => p.then(check)));
  return list(rows)[0] ? asProject(list(rows)[0], list(members)) : null;
}
export async function createSharedProject(data) { return check(await cloud.rpc('create_shared_project', {project: data})); }
export async function saveSharedProject(id, data, expected) { return check(await cloud.rpc('save_shared_project', {target: id, project: data, expected})); }
export async function deleteSharedProject(id) { check(await cloud.from('shared_projects').delete().eq('id', id)); }
export async function addProjectMember(id, friend) { check(await cloud.rpc('add_project_member', {target: id, friend})); }
export async function removeProjectMember(id, userId) { check(await cloud.from('project_members').delete().eq('project_id', id).eq('user_id', userId)); }

// Email invites (see supabase/groups.sql and supabase/functions/send-invite).
export async function createInvite(email, kind, target = null) { return check(await cloud.rpc('create_invite', {invite_email: email, invite_kind: kind, invite_target: target})); }
export async function cancelInvite(id) { check(await cloud.rpc('cancel_invite', {invite_id: id})); }
export async function acceptInvite(token) { return check(await cloud.rpc('accept_invite', {invite_token: token})); }
/** My invites still waiting to be accepted, for one group/project (or friend invites when target is null). */
export async function listInvites(kind, target = null) {
  let q = cloud.from('invites').select('id,token,email,kind,target,created_at,expires_at,emailed_at')
    .eq('kind', kind).is('accepted_at', null).is('cancelled_at', null).gt('expires_at', new Date().toISOString()).order('created_at', {ascending: false});
  q = target ? q.eq('target', target) : q.is('target', null);
  return list(check(await q));
}
/** Ask the server to email an invite. Returns null when it was sent, otherwise why it wasn't (the app then offers the link instead). */
export async function emailInvite(id) {
  try {
    const {data, error} = await cloud.functions.invoke('send-invite', {body: {invite_id: id}});
    if (error) {
      let reason = '';
      try { reason = (await error.context?.json?.())?.error || ''; } catch { /* not JSON */ }
      return reason || 'Email sending is not set up yet.';
    }
    return data?.sent ? null : (data?.error || 'The email could not be sent.');
  } catch { return 'Email sending is not available right now.'; }
}
export const inviteLink = token => `${location.origin}${location.pathname}?invite=${encodeURIComponent(token)}`;

// Group meeting times (see supabase/groups.sql).
export async function setGroupMeeting(groupId, meeting) { return check(await cloud.rpc('set_group_meeting', {target: groupId, meeting})); }
/** Groups I'm in that have a meeting time, for reminders. */
export async function loadGroupMeetings() { return list(check(await cloud.from('reading_groups').select('id,name,meeting').not('meeting', 'is', null))); }
/** My own profile row (user ID, name, photo), for the sidebar. */
export async function loadMyProfile(id) { return check(await cloud.from('profiles').select('handle,display_name,avatar_url').eq('id', id).maybeSingle()); }
/** Project owner: remove every member's version of one paper. */
export async function removeProjectTile(projectId, tileId) { check(await cloud.from('project_shares').delete().eq('project_id', projectId).eq('tile_id', tileId)); }
/** Admins rename a group (allowed by the "Admins rename group" policy). */
export async function renameGroup(id, name) { check(await cloud.from('reading_groups').update({name}).eq('id', id)); }

// Friend profiles and people search (see supabase/groups.sql).
/** A friend's reading summary (counts, months, top topics; no titles), or my own. */
export async function friendProfile(id) { return check(await cloud.rpc('friend_profile', {other: id})); }
/** Hide or show my reading summary from friends. */
export async function setStatsHidden(hide) { check(await cloud.rpc('set_stats_hidden', {hide})); }
/** People whose user ID or name starts with the query (2+ characters), with how they relate to me. */
export async function searchPeople(query) { return list(check(await cloud.rpc('search_profiles', {query}))); }
