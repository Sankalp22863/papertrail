import test from 'node:test';
import assert from 'node:assert/strict';
import {invertedToText, fromOpenAlex, discoverQuery, notInLibrary, rankBySimilarity} from '../src/discover-core.js';

test('OpenAlex abstracts are rebuilt from their word positions', () => {
  assert.equal(invertedToText({Attention: [0], is: [1, 4], all: [2], you: [3]}), 'Attention is all you is');
  assert.equal(invertedToText(null), '');
});
test('an OpenAlex work maps to a paper-like result', () => {
  const r = fromOpenAlex({id: 'https://openalex.org/W1', doi: 'https://doi.org/10.48550/arxiv.1706.03762', display_name: 'Attention Is All You Need', publication_year: 2017, cited_by_count: 9,
    authorships: [{author: {display_name: 'A. Vaswani'}}, {author: {display_name: 'N. Shazeer'}}, {author: {display_name: 'N. Parmar'}}],
    primary_location: {source: {display_name: 'NeurIPS'}}, abstract_inverted_index: {Transformers: [0], rock: [1]}});
  assert.deepEqual([r.openalex, r.doi, r.authors, r.year, r.venue, r.url, r.abstract, r.citedBy],
    ['W1', '10.48550/arxiv.1706.03762', 'A. Vaswani et al.', '2017', 'NeurIPS', 'https://doi.org/10.48550/arxiv.1706.03762', 'Transformers rock', 9]);
});
test('the search phrase is the title plus keyword tags', () => {
  const q = discoverQuery({id: 'p', title: 'Paged KV cache: serving!', abstract: 'The KV cache is paged. Paging the KV cache cuts fragmentation.'});
  assert.match(q, /^Paged KV cache serving/);
  assert.ok(!q.includes('!'));
  assert.match(discoverQuery(null), /machine learning/);
});
test('results already in the library are hidden', () => {
  const lib = [{id: 'a', url: 'https://arxiv.org/abs/1706.03762', title: 'Attention Is All You Need'}];
  const items = [{id: 'x', url: 'https://doi.org/10.1/other', title: 'Attention is all you need'}, {id: 'y', url: 'https://doi.org/10.1/new', title: 'Something new entirely'}];
  assert.deepEqual(notInLibrary(items, lib).map(i => i.id), ['y']);
});
test('results are ranked by abstract similarity to the chosen paper', () => {
  const seed = {id: 's', title: 'FlashAttention', abstract: 'Tiling attention reduces memory traffic between HBM and SRAM.'};
  const items = [
    {id: 'far', title: 'Protein folding', abstract: 'Predicting protein structure from sequence.', citedBy: 999},
    {id: 'near', title: 'Memory-efficient attention', abstract: 'Attention with less memory traffic via tiling.', citedBy: 1},
  ];
  const ranked = rankBySimilarity(seed, items);
  assert.equal(ranked[0].item.id, 'near');
  assert.ok(ranked[0].score > ranked[1].score);
  assert.ok(ranked[0].shared.length > 0);
  assert.equal(rankBySimilarity(null, items)[0].item.id, 'far', 'without a paper, most-cited first');
});
