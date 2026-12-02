// Abstract similarity for reading suggestions, computed locally (no network, nothing leaves the browser).
// Each paper becomes a TF-IDF vector over its title, abstract, takeaway, summary sections, notes, and
// topics; words that are rare across the library weigh more. Papers are compared with cosine similarity.

export const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into
is it its itself just me more most my no nor not now of off on once only or other our ours out over own paper papers propose proposed
same she should so some such than that the their them then there these they this those through to too under until up us use used uses
using very via was we were what when where which while who whom why will with would you your show shows shown results result approach
pre post non sub multi semi anti self co re
method methods based new novel work works study studies first one two three also however thus within without across among`.split(/\s+/));

/** Lower-case words, minus stop words, with plurals folded (models → model). */
export function terms(text = '') {
  return String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(w => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
}
/** The text a paper is judged by; the title and topics count double. */
export function paperText(p = {}) {
  const topics = (p.groups || []).join(' ');
  return [p.title, p.title, topics, topics, p.abstract, p.takeaway, p.methods, p.findings, p.limitations, p.nextSteps, p.notes].filter(Boolean).join(' ');
}

const cache = new WeakMap();
/** IDF weights and a normalized vector per paper id. Cached per library array. */
export function buildIndex(papers) {
  if (cache.has(papers)) return cache.get(papers);
  const docs = papers.map(p => ({id: p.id, words: terms(paperText(p))}));
  const df = new Map();
  for (const d of docs) for (const w of new Set(d.words)) df.set(w, (df.get(w) || 0) + 1);
  const n = Math.max(docs.length, 1), idf = w => Math.log((n + 1) / ((df.get(w) || 0) + 1)) + 1;
  const vectorOf = words => {
    const tf = new Map();
    for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
    const v = new Map();
    for (const [w, c] of tf) v.set(w, (1 + Math.log(c)) * idf(w));
    return normalize(v);
  };
  const index = {vectors: new Map(docs.map(d => [d.id, vectorOf(d.words)])), vectorOf, idf};
  cache.set(papers, index);
  return index;
}
function normalize(v) {
  let sum = 0; for (const x of v.values()) sum += x * x;
  const len = Math.sqrt(sum) || 1, out = new Map();
  for (const [w, x] of v) out.set(w, x / len);
  return out;
}
export function cosine(a, b) {
  if (!a || !b) return 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0; for (const [w, x] of small) { const y = large.get(w); if (y) dot += x * y; }
  return dot;
}
/** The average direction of several vectors (a "profile" of a set of papers). */
export function centroid(vectors) {
  const sum = new Map();
  for (const v of vectors) for (const [w, x] of v) sum.set(w, (sum.get(w) || 0) + x);
  return sum.size ? normalize(sum) : null;
}
/** The words that contribute most to two vectors' similarity: the "why" behind a suggestion. */
export function sharedTerms(a, b, limit = 3) {
  if (!a || !b) return [];
  return [...a].filter(([w]) => b.has(w)).map(([w, x]) => [w, x * b.get(w)]).sort((m, n) => n[1] - m[1]).slice(0, limit).map(([w]) => w);
}

const MIN_MATCH = 0.05;
function rank(candidates, profile, index) {
  return candidates.map(paper => {
    const v = index.vectors.get(paper.id);
    return {paper, score: cosine(v, profile), shared: sharedTerms(v, profile)};
  }).filter(s => s.score >= MIN_MATCH).sort((a, b) => b.score - a.score);
}
/** A profile for a goal: its papers, or (with none yet) its title and topic. */
function goalProfile(goal, goalPapers, index) {
  if (goalPapers.length) return centroid(goalPapers.map(p => index.vectors.get(p.id)).filter(Boolean));
  const words = terms(`${goal.title || ''} ${goal.group || ''} ${goal.group || ''}`);
  return words.length ? index.vectorOf(words) : null;
}

/** Unread library papers that resemble the goal, best first: candidates to add. */
export function suggestForGoal(goal, goalPapers, library, limit = 3) {
  const index = buildIndex(library), inGoal = new Set(goalPapers.map(p => p.id));
  const profile = goalProfile(goal, goalPapers, index);
  if (!profile) return [];
  return rank(library.filter(p => !inGoal.has(p.id) && p.status !== 'Read'), profile, index).slice(0, limit);
}

/**
 * The goal's next paper: papers already being read come first; otherwise the unread paper closest to what
 * has been read in this goal (or to the whole goal when nothing is read yet).
 */
export function nextInGoal(goal, goalPapers, library) {
  const unread = goalPapers.filter(p => p.status !== 'Read');
  if (!unread.length) return null;
  const index = buildIndex(library), read = goalPapers.filter(p => p.status === 'Read');
  const basis = read.length ? 'read' : 'goal';
  const profile = read.length ? centroid(read.map(p => index.vectors.get(p.id)).filter(Boolean)) : goalProfile(goal, goalPapers, index);
  const scored = unread.map(paper => {
    const v = index.vectors.get(paper.id);
    // Against the whole goal, leave the paper itself out so it doesn't match itself.
    const ref = basis === 'read' ? profile : centroid(goalPapers.filter(p => p.id !== paper.id).map(p => index.vectors.get(p.id)).filter(Boolean));
    return {paper, score: cosine(v, ref), shared: sharedTerms(v, ref), basis};
  });
  scored.sort((a, b) => (b.paper.status === 'Reading') - (a.paper.status === 'Reading') || b.score - a.score);
  return scored[0];
}

/** How similar each option is to a set of chosen papers (for sorting a picker). */
export function similarityTo(chosen, options, library) {
  const index = buildIndex(library);
  const profile = centroid(chosen.map(p => index.vectors.get(p.id)).filter(Boolean));
  return new Map(options.map(p => [p.id, profile ? cosine(index.vectors.get(p.id), profile) : 0]));
}
export const percent = score => `${Math.round(Math.min(score, 1) * 100)}%`;

// Words too generic to be a useful tag on their own.
const GENERIC = new Set('model data system performance problem technique framework different existing large high low efficient significant improve improvement evaluation design implementation analysis application applications task tasks set number time cost order case way state art'.split(' '));
const words = text => String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9-]+/).map(w => w.replace(/^-+|-+$/g, '')).filter(Boolean);
const tagCase = t => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Tags suggested from a paper's own text: first the authors' "Keywords:" / "Index Terms" list if present,
 * then the most distinctive words and two-word phrases of the title and abstract (frequent here, rare
 * in the rest of the library). Existing tags are left out.
 */
export function keywordTags(paper, library = [], existing = [], limit = 6) {
  const have = new Set(existing.map(t => t.trim().toLowerCase()));
  const out = [], seen = new Set();
  const push = (tag, source) => { const key = tag.toLowerCase(); if (tag && !have.has(key) && !seen.has(key)) { seen.add(key); out.push({tag, source}); } };
  const listed = String([paper.abstract, paper.notes].filter(Boolean).join('\n')).match(/(?:key\s*words?|index\s+terms)\s*[:—–-]+\s*([^\n]+)/i);
  if (listed) for (const k of listed[1].split(/[;,•·]|\.\s/)) { const t = k.trim().replace(/[.\s]+$/, ''); if (t.length >= 2 && t.length <= 40) push(tagCase(t.toLowerCase()), 'keywords'); }

  const body = (listed ? String(paper.abstract || '').replace(listed[0], '') : paper.abstract) || '';
  const seq = [...words(paper.title).map(w => [w, 3]), ['|', 0], ...words(body).map(w => [w, 1])];
  const counts = new Map();
  const add = (term, weight, bigram) => { const c = counts.get(term) || {w: 0, bigram}; c.w += weight; counts.set(term, c); };
  for (let i = 0; i < seq.length; i++) {
    const [w, weight] = seq[i];
    // Two-letter words are allowed inside phrases ("KV cache", "ML systems"); single-word tags need 4+ letters.
    const ok = x => x && x !== '|' && x.length > 1 && !STOP.has(x) && !/^\d+$/.test(x);
    if (ok(w) && !GENERIC.has(w) && w.length > 3) add(w, weight, false);
    const nxt = seq[i + 1]?.[0];
    if (ok(w) && ok(nxt)) add(`${w} ${nxt}`, weight, true);
  }
  const others = library.filter(p => p.id !== paper.id).map(p => ` ${words(paperText(p)).join(' ')} `);
  const n = others.length;
  const scored = [...counts].map(([term, c]) => {
    const df = others.filter(d => d.includes(` ${term} `)).length;
    return {term, score: c.w * Math.log((n + 2) / (df + 1)) * (c.bigram ? 1.6 : 1), bigram: c.bigram, count: c.w};
  }).filter(x => x.count >= 2 || x.bigram && x.count >= 1 && x.score > 1.5).sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const x of scored) {
    if (chosen.length >= limit) break;
    // Skip a word already covered by a chosen phrase, and a phrase whose words are both chosen.
    if (!x.bigram && chosen.some(c => c.bigram && c.term.split(' ').includes(x.term))) continue;
    if (x.bigram && x.term.split(' ').every(w => chosen.some(c => !c.bigram && c.term === w))) continue;
    if (x.bigram && chosen.some(c => c.bigram && c.term.split(' ').some(w => x.term.split(' ').includes(w)))) continue; // no overlapping fragments
    chosen.push(x);
  }
  // Keep the paper's own spelling (e.g. "KV cache", "GPU kernels").
  const source = `${paper.title || ''} ${body}`;
  const surface = term => source.match(new RegExp(`\\b${term.split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]+')}\\b`, 'i'))?.[0] || term;
  for (const c of chosen) push(tagCase(surface(c.term)), 'text');
  return out.slice(0, limit);
}

/**
 * Candidates that resemble a set of example documents (e.g. papers shared in a group), best first.
 * Examples and candidates are paper-like objects with an id; they are indexed together.
 */
export function suggestLike(examples, candidates, limit = 3) {
  if (!examples.length || !candidates.length) return [];
  const index = buildIndex([...examples, ...candidates]);
  const profile = centroid(examples.map(e => index.vectors.get(e.id)).filter(Boolean));
  return profile ? rank(candidates, profile, index).slice(0, limit) : [];
}
/** Paper-like documents for papers shared in a group: one per tile, merging every member's version. */
export function tileDocs(tiles) {
  return tiles.map(t => {
    const ps = t.versions.map(v => v.paper || {});
    const join = k => ps.map(p => p[k]).filter(Boolean).join(' ');
    return {id: `tile:${t.id}`, title: ps[0]?.title || '', abstract: join('abstract'), takeaway: join('takeaway'), methods: join('methods'), findings: join('findings'), notes: join('notes'), groups: [...new Set(ps.flatMap(p => p.topics || []))]};
  });
}
