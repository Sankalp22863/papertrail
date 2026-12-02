import test from 'node:test';
import assert from 'node:assert/strict';
import {terms, buildIndex, cosine, suggestForGoal, nextInGoal, similarityTo} from '../src/similarity.js';

const P = (id, title, abstract, status = 'To read', groups = []) => ({id, title, abstract, status, groups});
const library = [
  P('flash', 'FlashAttention', 'Tiling attention reduces memory traffic between GPU HBM and SRAM for transformer training.', 'Read', ['Memory systems']),
  P('paged', 'PagedAttention', 'Paging the KV cache reduces memory fragmentation and memory traffic when serving transformer attention.', 'To read'),
  P('ring', 'Ring Attention', 'Blockwise attention across devices removes the memory limit on context length for transformers.', 'To read'),
  P('lora', 'LoRA', 'Low-rank adapters fine-tune large language models with few trainable parameters.', 'To read', ['Post-training']),
  P('tvm', 'TVM', 'An optimizing compiler generates tensor programs for deep learning on diverse hardware backends.', 'To read', ['Compilers']),
  P('halide', 'Halide', 'A language and compiler that separates algorithm from schedule for image processing pipelines.', 'Reading', ['Compilers']),
];

test('terms drop stop words and fold plurals', () => {
  assert.deepEqual(terms('Using the models for Compilers and studies'), ['model', 'compiler']);
});
test('similar abstracts score higher than unrelated ones', () => {
  const ix = buildIndex(library);
  const flash = ix.vectors.get('flash');
  assert.ok(cosine(flash, ix.vectors.get('paged')) > cosine(flash, ix.vectors.get('lora')));
  assert.ok(cosine(flash, ix.vectors.get('paged')) > 0.1);
  assert.equal(Math.round(cosine(flash, flash) * 1000) / 1000, 1);
});
test('goal suggestions: unread papers like the goal, with the shared words', () => {
  const goal = {title: 'Efficient attention'};
  const picks = suggestForGoal(goal, [library[0]], library);
  assert.deepEqual(picks.slice(0, 2).map(s => s.paper.id).sort(), ['paged', 'ring']);
  assert.ok(picks[0].shared.includes('attention') || picks[0].shared.includes('memory'));
  assert.ok(!picks.some(s => s.paper.id === 'flash'), 'papers already in the goal are not suggested');
});
test('a goal with no papers yet is matched by its title and topic', () => {
  const picks = suggestForGoal({title: 'Compiler scheduling', group: 'Compilers'}, [], library);
  // Halide (compiler + schedule) and TVM (compiler) both match; unrelated papers don't lead.
  assert.deepEqual(picks.slice(0, 2).map(s => s.paper.id).sort(), ['halide', 'tvm']);
});
test('next in goal: in-progress first, then closest to what was read', () => {
  const goal = {title: 'Attention'};
  const next = nextInGoal(goal, [library[0], library[3], library[1]], library);
  assert.equal(next.paper.id, 'paged');
  assert.equal(next.basis, 'read');
  const withReading = nextInGoal({title: 'x'}, [library[4], library[5]], library);
  assert.equal(withReading.paper.id, 'halide');
  assert.equal(nextInGoal(goal, [library[0]], library), null);
});
test('picker similarity ranks options against chosen papers', () => {
  const sim = similarityTo([library[0]], library.slice(1), library);
  assert.ok(sim.get('paged') > sim.get('tvm'));
});
test('a lone unread paper is not compared with itself', () => {
  const next = nextInGoal({title: 'x'}, [library[1]], library);
  assert.equal(next.paper.id, 'paged');
  assert.equal(next.score, 0);
});
import {keywordTags} from '../src/similarity.js';
test("keyword tags: the authors' list first, then distinctive phrases from the paper", () => {
  const paper = {id: 'n', title: 'Systolic Arrays for Sparse Attention', abstract: 'We map sparse attention onto systolic arrays. Systolic arrays reuse operands; sparse attention skips zero blocks, so systolic arrays stay busy.\nIndex Terms—Systolic arrays, sparsity, hardware accelerators.'};
  const tags = keywordTags(paper, library, ['Hardware accelerators']);
  assert.deepEqual(tags.slice(0, 2).map(t => [t.tag, t.source]), [['Systolic arrays', 'keywords'], ['Sparsity', 'keywords']]);
  assert.ok(!tags.some(t => t.tag.toLowerCase() === 'hardware accelerators'), 'existing tags are skipped');
  assert.ok(tags.some(t => t.source === 'text' && /sparse attention/i.test(t.tag)));
  assert.ok(tags.length <= 6);
});
test('keyword tags without a keyword list use the title and abstract', () => {
  const tags = keywordTags({id: 'x', title: 'Paged KV cache for serving', abstract: 'The KV cache is paged. Paging the KV cache cuts fragmentation of KV cache memory during serving.'}, library);
  assert.equal(tags[0].source, 'text');
  assert.ok(tags.some(t => /kv cache/i.test(t.tag)));
});
import {suggestLike, tileDocs} from '../src/similarity.js';
test('group suggestions: library papers like the papers shared in the group', () => {
  const tiles = [{id: 't1', versions: [{paper: {title: 'FlashAttention', abstract: 'Tiling attention reduces memory traffic for transformer training.', topics: ['Memory systems']}}, {paper: {title: 'FlashAttention', notes: 'IO-aware attention, HBM vs SRAM.'}}]}];
  const docs = tileDocs(tiles);
  assert.equal(docs[0].id, 'tile:t1');
  assert.match(docs[0].notes, /IO-aware/);
  const picks = suggestLike(docs, library.filter(p => p.id !== 'flash'), 2);
  assert.ok(['paged', 'ring'].includes(picks[0].paper.id));
  assert.deepEqual(suggestLike([], library), []);
});
