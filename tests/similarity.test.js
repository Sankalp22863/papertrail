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
