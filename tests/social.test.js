import test from 'node:test';
import assert from 'node:assert/strict';
import {groupRatings, memberActions, roleLabel, cleanHandle, handleProblem, shareSnapshot, shareKeys, sameSnapshot, shareChanges, buildTiles, inLibrary, friendLists, displayName, initials, avatarUrl, MAX_SHARERS} from '../src/social-core.js';

const paper = {id: 'p1', title: 'Efficient Memory Systems for Training', url: 'https://doi.org/10.1145/x', status: 'Read', takeaway: 'Short.', groups: ['Memory'],
  notes: 'private notes', ratings: {Memory: 5}, file: {id: 'user-id/file.pdf'}, abstract: 'a'.repeat(5000)};

test('snapshots share notes, the cloud PDF, and ratings by default', () => {
  const cloudPaper = {...paper, file: {id: 'user-id/file.pdf', name: 'annotated.pdf', local: false}};
  const s = shareSnapshot(cloudPaper);
  assert.equal(s.title, paper.title);
  assert.deepEqual(s.topics, ['Memory']);
  assert.equal(s.notes, 'private notes');
  assert.deepEqual(s.pdf, {path: 'user-id/file.pdf', name: 'annotated.pdf'});
  assert.deepEqual(s.include, {notes: true, pdf: true, ratings: true});
  assert.deepEqual(s.ratings, {Memory: 5});
  for (const key of ['file', 'groups', 'id']) assert.equal(key in s, false, key);
  assert.equal(s.abstract.length, 2500);
  const lean = shareSnapshot(cloudPaper, {notes: false, pdf: false, ratings: false});
  assert.equal('notes' in lean, false); assert.equal('pdf' in lean, false); assert.equal('ratings' in lean, false);
  assert.equal('pdf' in shareSnapshot({...paper, file: {id: 'x', local: true}}), false, 'browser-only PDFs cannot be shared');
});
test('older shares (no choice stored) are upgraded to share everything', () => {
  const cloudPaper = {...paper, file: {id: 'user-id/file.pdf', name: 'a.pdf', local: false}};
  const old = {...shareSnapshot(paper, {notes: false, pdf: false})}; delete old.include;
  const {update} = shareChanges([{group_id: 'g', tile_id: 't', paper_id: 'p1', paper_keys: shareKeys(paper), paper: old}], [cloudPaper]);
  assert.equal(update.length, 1);
  assert.deepEqual(update[0].include, {notes: true, pdf: true, ratings: true});
  const kept = shareSnapshot(cloudPaper, {notes: false, pdf: true, ratings: false});
  assert.equal(shareChanges([{group_id: 'g', tile_id: 't', paper_id: 'p1', paper_keys: shareKeys(paper), paper: kept}], [cloudPaper]).update.length, 0, 'a chosen subset is respected');
});
test('share keys reuse paper keys (DOI first)', () => {
  assert.deepEqual(shareKeys(paper), ['doi:10.1145/x', 'title:efficient memory systems for training']);
  assert.deepEqual(shareKeys({title: 'short'}), []);
});
test('snapshot comparison ignores key order and spots edits', () => {
  const reordered = Object.fromEntries(Object.entries(shareSnapshot(paper)).reverse());
  assert.equal(sameSnapshot(reordered, paper), true);
  assert.equal(sameSnapshot(reordered, {...paper, takeaway: 'Changed.'}), false);
  assert.equal(sameSnapshot(reordered, {...paper, notes: 'edited notes are shared too'}), false);
  assert.equal(sameSnapshot(reordered, {...paper, ratings: {Memory: 1}}), false, 'rating changes update the shared copy');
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
test('user IDs: @, spaces, and capitals are ignored; format is checked', () => {
  assert.equal(cleanHandle('  @Ada_L '), 'ada_l');
  assert.equal(handleProblem('@Ada_L'), '');
  assert.match(handleProblem('ab'), /3-20/);
  assert.match(handleProblem('has space'), /3-20/);
  assert.match(handleProblem('a'.repeat(21)), /3-20/);
  assert.equal(displayName({handle: 'ada_4821', email: 'x@y.z'}), 'ada_4821');
});
test('group roles: admins manage members, only the owner manages admins', () => {
  const roles = {own: 'admin', adm: 'admin', mem: 'member'};
  const may = (me, target) => memberActions({me, ownerId: 'own', roles, target});
  assert.deepEqual(may('own', 'adm'), {remove: true, promote: false, demote: true});
  assert.deepEqual(may('own', 'mem'), {remove: true, promote: true, demote: false});
  assert.deepEqual(may('adm', 'mem'), {remove: true, promote: true, demote: false});
  assert.deepEqual(may('adm', 'own'), {remove: false, promote: false, demote: false});
  assert.deepEqual(may('adm', 'adm'), {remove: false, promote: false, demote: false});
  assert.deepEqual(may('mem', 'adm'), {remove: false, promote: false, demote: false});
  assert.deepEqual([roleLabel('own', 'own', roles), roleLabel('adm', 'own', roles), roleLabel('mem', 'own', roles)], ['owner', 'admin', 'member']);
});
test('shares made before ratings could be chosen start sharing ratings', () => {
  const lastWeek = {...shareSnapshot(paper, {notes: true, pdf: true, ratings: false})};
  lastWeek.include = {notes: true, pdf: true};
  delete lastWeek.ratings;
  const {update} = shareChanges([{group_id: 'g', tile_id: 't', paper_id: 'p1', paper_keys: shareKeys(paper), paper: lastWeek}], [paper]);
  assert.deepEqual(update[0].include, {notes: true, pdf: true, ratings: true});
});
test('group ratings average every shared rating per topic', () => {
  const v = ratings => ({paper: {ratings}});
  assert.deepEqual(groupRatings([v({Memory: 5, Compilers: 2}), v({memory: 4}), v({}), {paper: {}}, v({Memory: 9})]), [
    {category: 'Memory', avg: 4.5, count: 2},
    {category: 'Compilers', avg: 2, count: 1},
  ]);
});
import {decksByPerson, versionSearchable} from '../src/social-core.js';
test('decks: one per person, papers newest first, shared papers in each sharer\'s deck', () => {
  const v = (user_id, shared_at, title) => ({user_id, shared_at, paper: {title}});
  const tiles = [
    {id: 't1', versions: [v('ada', '2026-11-01', 'A'), v('bob', '2026-11-05', 'A')]},
    {id: 't2', versions: [v('ada', '2026-11-09', 'B')]},
    {id: 't3', versions: [v('cy', '2026-11-20', 'C')]},
  ];
  const decks = decksByPerson(tiles);
  assert.deepEqual(decks.map(d => [d.user_id, d.tiles.length]), [['ada', 2], ['cy', 1], ['bob', 1]]);
  assert.deepEqual(decks[0].tiles.map(x => x.tile.id), ['t2', 't1']);
  assert.equal(decks[2].tiles[0].version.user_id, 'bob');
  assert.equal(versionSearchable({paper: {title: 'X', topics: ['Memory']}}).groups[0], 'Memory');
});
import {groupView} from '../src/social-core.js';
test('group view: preference and switching, but always by person above 25 papers', () => {
  assert.equal(groupView(5), 'all');
  assert.equal(groupView(11), 'people');
  assert.equal(groupView(5, 'people'), 'people');
  assert.equal(groupView(20, 'all'), 'all');
  assert.equal(groupView(5, 'people', 'all'), 'all');
  assert.equal(groupView(26, 'all', 'all'), 'people');
});
