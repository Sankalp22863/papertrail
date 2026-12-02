// Friends and reading groups in Supabase (see supabase/groups.sql).
import {cloud} from './storage';
import {shareSnapshot, shareKeys, shareChanges} from './social-core';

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
    cloud.from('reading_groups').select('id,name,owner_id,created_at').order('created_at'),
    cloud.from('reading_group_members').select('group_id,user_id,role,joined_at').order('joined_at'),
  ].map(p => p.then(check)));
  return {profiles: list(profiles), friendships: list(friendships), groups: list(groups), members: list(members)};
}
/** Sends a friend request to a user ID (ada_4821 or @ada_4821) or an email address. */
export async function requestFriend(target) { return check(await cloud.rpc('request_friend', {target})); }
/** Changes my user ID; returns the saved ID. */
export async function setHandle(wanted) { return check(await cloud.rpc('set_handle', {wanted})); }
export async function respondFriend(other, accept) { check(await cloud.rpc('respond_friend', {other, accept})); }
export async function removeFriend(me, other) {
  check(await cloud.from('friendships').delete().or(`and(requester.eq.${me},addressee.eq.${other}),and(requester.eq.${other},addressee.eq.${me})`));
}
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
  return list(check(await cloud.from('group_shares').select('group_id,user_id,tile_id,paper_id').filter('paper_keys', 'ov', literal)));
}
export async function sharePaper(groupId, paper) {
  const keys = shareKeys(paper);
  if (!keys.length) throw new Error('Add a DOI, arXiv link, or a longer title before sharing this paper.');
  return check(await cloud.rpc('share_paper', {target: groupId, library_paper_id: String(paper.id), keys, snapshot: shareSnapshot(paper)}));
}
export async function unshare(groupId, userId, tileId) {
  check(await cloud.from('group_shares').delete().eq('group_id', groupId).eq('user_id', userId).eq('tile_id', tileId));
}
/** Keep my shared snapshots in step with my library: refresh edited papers, remove deleted ones. */
export async function syncShares(papers, user) {
  const mine = list(check(await cloud.from('group_shares').select('group_id,tile_id,paper_id,paper_keys,paper').eq('user_id', user.id)));
  const {remove, update} = shareChanges(mine, papers);
  for (const row of remove) await unshare(row.group_id, user.id, row.tile_id);
  for (const {row, paper} of update) await sharePaper(row.group_id, paper);
  return remove.length + update.length;
}
