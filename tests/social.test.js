import test from 'node:test';
import assert from 'node:assert/strict';
import {shareSnapshot, shareKeys, sameSnapshot, shareChanges, buildTiles, inLibrary, friendLists, displayName, initials, avatarUrl, MAX_SHARERS} from '../src/social-core.js';

const paper = {id: 'p1', title: 'Efficient Memory Systems for Training', url: 'https://doi.org/10.1145/x', status: 'Read', takeaway: 'Short.', groups: ['Memory'],
  notes: 'private notes', ratings: {Memory: 5}, file: {id: 'user-id/file.pdf'}, abstract: 'a'.repeat(5000)};

test('snapshots share summary fields only, never notes, ratings, or PDFs', () => {
  const s = shareSnapshot(paper);
  assert.equal(s.title, paper.title);
  assert.deepEqual(s.topics, ['Memory']);
  for (const key of ['notes', 'ratings', 'file', 'groups', 'id']) assert.equal(key in s, false, key);
  assert.equal(s.abstract.length, 2500);
});
test('share keys reuse paper keys (DOI first)', () => {
  assert.deepEqual(shareKeys(paper), ['doi:10.1145/x', 'title:efficient memory systems for training']);
  assert.deepEqual(shareKeys({title: 'short'}), []);
});
test('snapshot comparison ignores key order and spots edits', () => {
  const reordered = Object.fromEntries(Object.entries(shareSnapshot(paper)).reverse());
  assert.equal(sameSnapshot(reordered, paper), true);
  assert.equal(sameSnapshot(reordered, {...paper, takeaway: 'Changed.'}), false);
  assert.equal(sameSnapshot(reordered, {...paper, notes: 'notes are not shared'}), true);
});
test('share changes: deleted papers are removed, edited ones refreshed, unchanged left alone', () => {
  const row = (id, p) => ({group_id: 'g', tile_id: 't' + id, paper_id: id, paper_keys: shareKeys(p), paper: shareSnapshot(p)});
  const other = {...paper, id: 'p2', title: 'Another Long Paper Title'};
  const rows = [row('p1', paper), row('p2', other), row('gone', paper)];
  const {remove, update} = shareChanges(rows, [{...paper, takeaway: 'New.'}, other]);
  assert.deepEqual(remove.map(r => r.paper_id), ['gone']);
  assert.deepEqual(update.map(u => u.row.paper_id), ['p1']);
});
test('tiles group versions, put mine first, cap at 10, and sort by latest activity', () => {
  const rows = [
    ...Array.from({length: 12}, (_, i) => ({tile_id: 'a', user_id: 'u' + i, shared_at: `2026-01-${String(i + 1).padStart(2, '0')}`})),
    {tile_id: 'b', user_id: 'me', shared_at: '2026-02-01'},
    {tile_id: 'a', user_id: 'me', shared_at: '2026-01-20'},
  ];
  const tiles = buildTiles(rows, 'me');
  assert.deepEqual(tiles.map(t => t.id), ['b', 'a']);
  assert.equal(tiles[1].versions.length, MAX_SHARERS);
  assert.equal(tiles[1].versions[0].user_id, 'me');
  assert.equal(tiles[1].versions[1].user_id, 'u0');
});
test('library matching, friend lists, and avatar helpers', () => {
  assert.equal(inLibrary(['doi:10.1145/x'], [paper]), true);
  assert.equal(inLibrary(['doi:10.9999/other'], [paper]), false);
  const lists = friendLists([{requester: 'me', addressee: 'a', status: 'accepted'}, {requester: 'b', addressee: 'me', status: 'pending'}, {requester: 'me', addressee: 'c', status: 'pending'}], 'me');
  assert.deepEqual(lists, {friends: ['a'], incoming: ['b'], outgoing: ['c']});
  assert.equal(displayName({email: 'ada.l@example.test'}), 'ada.l');
  assert.equal(initials({display_name: 'Ada Lovelace'}), 'AL');
  assert.equal(avatarUrl({avatar_url: 'javascript:alert(1)'}), '');
  assert.equal(avatarUrl({avatar_url: 'https://lh3.googleusercontent.com/a/x'}), 'https://lh3.googleusercontent.com/a/x');
});
