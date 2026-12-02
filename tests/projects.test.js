import test from 'node:test';
import assert from 'node:assert/strict';
import {PROJECT_TEMPLATES, newProject, projectProgress, projectPapers, captureSnapshot, linkKind, cleanLinks, slidesEmbedUrl} from '../src/projects-core.js';

test('templates create a full workflow starting at the first stage', () => {
  for (const t of PROJECT_TEMPLATES) {
    const p = newProject({title: ' Test ', templateId: t.id});
    assert.equal(p.title, 'Test');
    assert.deepEqual(p.stages.map(s => s.name), t.stages.map(s => s.name));
    assert.equal(p.currentStage, p.stages[0].id);
    assert.ok(p.stages.every(s => s.tasks.every(x => x.done === false && x.id)));
  }
  assert.equal(newProject({title: 'x', templateId: 'nope'}).template, 'research-paper');
});
test('progress counts tasks and reports the current stage', () => {
  const p = newProject({title: 'x', templateId: 'course-project'});
  p.stages[0].tasks[0].done = true; p.currentStage = p.stages[2].id;
  const g = projectProgress(p);
  assert.equal(g.done, 1); assert.equal(g.stage, 'Implementation'); assert.equal(g.stageIndex, 2);
  assert.equal(g.pct, Math.round(100 / g.total));
});
test('snapshots copy state by value, so later edits never change them', () => {
  const p = newProject({title: 'x', templateId: 'research-paper'});
  p.paperIds = ['a', 'gone'];
  const papers = [{id: 'a', status: 'Read'}];
  const s = captureSnapshot(p, papers, {title: 'Week 1', sections: {summary: ' Going well ', bogus: 'x'}, links: [{url: 'https://docs.google.com/presentation/d/abcdefghijk123/edit'}, {url: 'javascript:alert(1)'}]}, '2026-12-01T00:00:00Z');
  assert.equal(s.sections.summary, 'Going well');
  assert.equal('bogus' in s.sections, false);
  assert.deepEqual(s.links.map(l => [l.kind, l.label]), [['slides', 'Google Slides']]);
  assert.deepEqual([s.state.papers, s.state.papersRead, s.state.stage], [1, 1, 'Idea']);
  p.stages[0].tasks[0].done = true; p.stages[0].name = 'Renamed';
  assert.equal(s.state.done, 0); assert.equal(s.state.stages[0].name, 'Idea');
});
test('deleted papers drop out of a project', () => {
  assert.deepEqual(projectPapers({paperIds: ['a', 'b']}, [{id: 'b'}]).map(p => p.id), ['b']);
});
test('links are recognized by kind; only http(s) is kept', () => {
  assert.equal(linkKind('https://docs.google.com/presentation/d/x/edit'), 'slides');
  assert.equal(linkKind('https://docs.google.com/document/d/x/edit'), 'doc');
  assert.equal(linkKind('https://docs.google.com/spreadsheets/d/x'), 'sheet');
  assert.equal(linkKind('https://www.overleaf.com/project/1'), 'overleaf');
  assert.equal(linkKind('https://github.com/a/b'), 'github');
  assert.equal(linkKind('https://evil.example/docs.google.com/presentation'), 'link');
  assert.deepEqual(cleanLinks([{url: 'ftp://x'}, {url: 'not a url'}, {url: 'https://github.com/a/b', label: ' Repo '}]), [{url: 'https://github.com/a/b', kind: 'github', label: 'Repo'}]);
});
test('slides previews are built from the deck id only', () => {
  assert.equal(slidesEmbedUrl('https://docs.google.com/presentation/d/1AbC_def-GHIjk/edit#slide=id.p'), 'https://docs.google.com/presentation/d/1AbC_def-GHIjk/embed');
  assert.equal(slidesEmbedUrl('https://docs.google.com/presentation/d/e/2PACX-1vabcdefghij/pub'), 'https://docs.google.com/presentation/d/e/2PACX-1vabcdefghij/embed');
  assert.equal(slidesEmbedUrl('https://docs.google.com.evil.example/presentation/d/1AbC_def-GHIjk/edit'), '');
  assert.equal(slidesEmbedUrl('https://docs.google.com/document/d/1AbC_def-GHIjk/edit'), '');
});
import {paperRef, findInLibrary, projectPaperEntries, mergePaperRefs, toSharedData, sharedData} from '../src/projects-core.js';
test('shared projects keep paper references every member can see', () => {
  const mine = {id: 'm1', title: 'Attention Is All You Need', url: 'https://arxiv.org/abs/1706.03762', status: 'Read', notes: 'private'};
  const other = {id: 'm2', title: 'LoRA: Low-Rank Adaptation', url: 'https://arxiv.org/abs/2106.09685'};
  const project = {...newProject({title: 'p'}), paperIds: ['m1', 'gone']};
  const data = toSharedData(project, [mine, other]);
  assert.equal('paperIds' in data, false); assert.equal('id' in data, false);
  assert.deepEqual(data.paperRefs.map(r => r.title), ['Attention Is All You Need']);
  assert.equal('notes' in data.paperRefs[0], false);
  // A friend's reference to a paper I don't have stays when I pick mine.
  const theirs = paperRef({title: 'FlashAttention: Fast and Memory-Efficient', url: 'https://arxiv.org/abs/2205.14135'});
  const refs = mergePaperRefs([...data.paperRefs, theirs], [mine, other], ['m2']);
  assert.deepEqual(refs.map(r => r.title), ['FlashAttention: Fast and Memory-Efficient', 'LoRA: Low-Rank Adaptation']);
  const entries = projectPaperEntries({paperRefs: refs}, [mine, other]);
  assert.deepEqual(entries.map(e => e.paper?.id || null), [null, 'm2']);
  assert.equal(findInLibrary({keys: ['arxiv:1706.03762']}, [mine]).id, 'm1');
  assert.deepEqual(Object.keys(sharedData({id: 'x', shared: {}, title: 't'})), ['title']);
  const snap = captureSnapshot({...project, paperIds: undefined, paperRefs: data.paperRefs}, [mine]);
  assert.deepEqual([snap.state.papers, snap.state.papersRead], [1, 1]);
});
import {paperMatches} from '../src/projects-core.js';
test('paper search matches partial words in any order', () => {
  const p = {title: 'Tensor Compilers for Sparse Workloads', authors: 'Ada Lovelace', venue: 'PLDI', year: '2024', groups: ['Compilers']};
  assert.equal(paperMatches(p, 'tens comp'), true);
  assert.equal(paperMatches(p, 'COMP tens'), true);
  assert.equal(paperMatches(p, 'lovel pldi 2024'), true);
  assert.equal(paperMatches(p, 'tensor-compilers'), true);
  assert.equal(paperMatches(p, 'dense'), false);
  assert.equal(paperMatches(p, '  '), true);
});
