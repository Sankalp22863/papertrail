// Abstract similarity for reading suggestions, computed locally (no network, nothing leaves the browser).
// Each paper becomes a TF-IDF vector over its title, abstract, takeaway, summary sections, notes, and
// topics; words that are rare across the library weigh more. Papers are compared with cosine similarity.

const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into
is it its itself just me more most my no nor not now of off on once only or other our ours out over own paper papers propose proposed
same she should so some such than that the their them then there these they this those through to too under until up us use used uses
using very via was we were what when where which while who whom why will with would you your show shows shown results result approach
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
