// Discover: published papers related to one of yours, from OpenAlex (free, public, no key), with Crossref as
// a fallback. Only the search phrase (title and keyword tags) or a paper's DOI/OpenAlex id is sent; never notes.
import {paperKeys} from './ratings-core.js';
import {buildIndex, cosine, sharedTerms, keywordTags} from './similarity.js';

const API = 'https://api.openalex.org';
const SELECT = 'id,doi,display_name,publication_year,cited_by_count,primary_location,authorships,abstract_inverted_index';

/** OpenAlex stores abstracts as {word: [positions]}; rebuild the text. */
export function invertedToText(index) {
  if (!index) return '';
  const words = [];
  for (const [word, positions] of Object.entries(index)) for (const at of positions) words[at] = word;
  return words.filter(Boolean).join(' ');
}
/** An OpenAlex work as a paper-like result. */
export function fromOpenAlex(w = {}) {
  const doi = String(w.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  const names = (w.authorships || []).map(a => a.author?.display_name).filter(Boolean);
  const short = String(w.id || '').split('/').pop();
  return {
    id: `oa:${short}`, openalex: short, title: w.display_name || '', doi,
    authors: names.length > 2 ? `${names[0]} et al.` : names.join(', '),
    year: String(w.publication_year || ''), venue: w.primary_location?.source?.display_name || '',
    url: doi ? `https://doi.org/${doi}` : (w.primary_location?.landing_page_url || w.id || ''),
    abstract: invertedToText(w.abstract_inverted_index).slice(0, 4000), citedBy: w.cited_by_count || 0,
  };
}
/** The search phrase for a paper: its title plus its top keyword tags. */
export function discoverQuery(paper, library = []) {
  if (!paper) return 'machine learning computer architecture memory systems compilers';
  const tags = keywordTags(paper, library, [], 4).map(t => t.tag);
  return [paper.title, ...tags].join(' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}
/** Results whose DOI/arXiv/title matches a paper already in the library are left out. */
export function notInLibrary(items, library) {
  const have = new Set(library.flatMap(p => paperKeys(p)));
  return items.filter(it => !paperKeys({url: it.url, title: it.title}).some(k => have.has(k)));
}
/** Order results by abstract similarity to the chosen paper (then citations), with match and shared terms. */
export function rankBySimilarity(paper, items) {
  if (!paper) return items.map(item => ({item, score: 0, shared: []})).sort((a, b) => b.item.citedBy - a.item.citedBy);
  const seed = {...paper, id: '__seed'};
  const index = buildIndex([seed, ...items]);
  const v = index.vectors.get('__seed');
  return items.map(item => { const w = index.vectors.get(item.id); return {item, score: cosine(v, w), shared: sharedTerms(w, v)}; })
    .sort((a, b) => b.score - a.score || b.item.citedBy - a.item.citedBy);
}

async function get(path, signal) {
  const res = await fetch(`${API}${path}`, {signal});
  if (!res.ok) throw new Error(`OpenAlex is unavailable (${res.status}).`);
  return res.json();
}
/** The chosen paper in OpenAlex: by DOI, then arXiv DOI, then an exact title match. Null if not found. */
export async function findWork(paper, signal) {
  const keys = paperKeys(paper);
  const doi = keys.find(k => k.startsWith('doi:'))?.slice(4), arxiv = keys.find(k => k.startsWith('arxiv:'))?.slice(6);
  for (const d of [doi, arxiv && `10.48550/arxiv.${arxiv}`].filter(Boolean)) {
    try { return fromOpenAlex(await get(`/works/doi:${encodeURIComponent(d)}?select=${SELECT}`, signal)); }
    catch (e) { if (e.name === 'AbortError') throw e; }
  }
  if (!paper.title) return null;
  const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const r = await get(`/works?search=${encodeURIComponent(paper.title)}&per_page=5&select=${SELECT}`, signal);
  const hit = (r.results || []).find(w => norm(w.display_name) === norm(paper.title));
  return hit ? fromOpenAlex(hit) : null;
}
export async function searchWorks(query, signal) {
  const r = await get(`/works?search=${encodeURIComponent(query)}&per_page=25&select=${SELECT}`, signal);
  return (r.results || []).map(fromOpenAlex);
}
/** Papers that cite this one (most-cited first), and the papers it references. */
export async function citingWorks(openalexId, signal) {
  const r = await get(`/works?filter=cites:${openalexId}&per_page=25&sort=cited_by_count:desc&select=${SELECT}`, signal);
  return {items: (r.results || []).map(fromOpenAlex), total: r.meta?.count || 0};
}
export async function referencedWorks(openalexId, signal) {
  const r = await get(`/works?filter=cited_by:${openalexId}&per_page=50&sort=cited_by_count:desc&select=${SELECT}`, signal);
  return {items: (r.results || []).map(fromOpenAlex), total: r.meta?.count || 0};
}
/** Crossref fallback for the related search (no abstracts there). */
export async function searchCrossref(query, signal) {
  const res = await fetch(`https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=20&select=DOI,title,author,published,container-title,URL`, {signal});
  if (!res.ok) throw new Error('Paper search is unavailable. Please try again later.');
  const json = await res.json();
  return (json.message?.items || []).filter(p => p.title?.[0]).map(p => {
    const names = (p.author || []).map(a => `${a.given || ''} ${a.family || ''}`.trim()).filter(Boolean);
    return {id: `cr:${p.DOI}`, title: p.title[0], doi: p.DOI, authors: names.length > 2 ? `${names[0]} et al.` : names.join(', '),
      year: String(p.published?.['date-parts']?.[0]?.[0] || ''), venue: p['container-title']?.[0] || '', url: `https://doi.org/${p.DOI}`, abstract: '', citedBy: 0};
  });
}
