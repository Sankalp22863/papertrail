import React, {useEffect, useRef, useState} from 'react';
import {Search, Plus, ArrowUpRight, Quote, BookOpenCheck, Sparkles} from 'lucide-react';
import {CommunityRatings, usePage, ShowMore} from './ui';
import {PaperSearchSelect} from './PaperSearch';
import {safeUrl} from './research';
import {cloud} from './storage';
import {loadSummaries} from './ratings';
import {paperKeys, summaryFor} from './ratings-core';
import {suggestLike, percent} from './similarity';
import {discoverQuery, findWork, searchWorks, searchCrossref, citingWorks, referencedWorks, notInLibrary, rankBySimilarity} from './discover-core';

const TABS = [['related', 'Related', Sparkles], ['cited', 'Cited by', Quote], ['refs', 'References', BookOpenCheck]];

/** Find related published work for a paper: similar papers, papers citing it, and its references. */
export function Discover({papers, onOpen, onAdd}) {
  const [seed, setSeed] = useState(papers[0]?.id || ''), [tab, setTab] = useState('related');
  const [lists, setLists] = useState({}), [loading, setLoading] = useState(''), [error, setError] = useState(''), [summaries, setSummaries] = useState({});
  const work = useRef({}), controller = useRef();
  useEffect(() => () => controller.current?.abort(), []);
  const current = papers.find(p => p.id === seed);
  const connections = current ? suggestLike([current], papers.filter(p => p.id !== current.id), 3) : [];

  function reset(id) { controller.current?.abort(); setSeed(id); setLists({}); setError(''); setTab('related'); work.current = {}; }
  async function load(which) {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const timer = setTimeout(() => abort.abort(), 20000);
    setTab(which); setLoading(which); setError('');
    try {
      let items = [], total = 0, source = 'OpenAlex';
      if (which === 'related') {
        const query = discoverQuery(current, papers);
        try { items = await searchWorks(query, abort.signal); }
        catch (e) { if (e.name === 'AbortError') throw e; items = await searchCrossref(query, abort.signal); source = 'Crossref'; }
      } else {
        if (!(seed in work.current)) work.current[seed] = await findWork(current, abort.signal);
        const found = work.current[seed];
        if (!found) throw new Error('This paper wasn’t found in OpenAlex. Citations need a DOI, an arXiv link, or the exact published title.');
        ({items, total} = await (which === 'cited' ? citingWorks : referencedWorks)(found.openalex, abort.signal));
      }
      items = items.filter(it => it.title && it.title.toLowerCase() !== current?.title?.toLowerCase());
      const fresh = notInLibrary(items, papers);
      setLists(l => ({...l, [which]: {ranked: rankBySimilarity(current, fresh), hidden: items.length - fresh.length, total, source}}));
      if (cloud) loadSummaries(fresh.flatMap(it => paperKeys({url: it.url, title: it.title}))).then(s => setSummaries(x => ({...x, ...s}))).catch(() => {});
    } catch (e) {
      if (abort.signal.aborted && controller.current !== abort) return; // replaced by a newer request
      setError(e.name === 'AbortError' ? 'Search timed out. Please try again.' : e.message);
    } finally { clearTimeout(timer); if (controller.current === abort) setLoading(''); }
  }
  const list = lists[tab];
  const [pageN, morePage] = usePage(`${seed}|${tab}|${list?.ranked.length}`);
  return <>
    <div className="discover-banner"><span className="discover-symbol"><Search size={22}/></span><div><h2>Find related work</h2><p>Pick a paper: see similar papers in your library, then published papers like it, the papers that cite it, and its references.</p></div></div>
    <div className="discovery-controls">
      <div className="discovery-start"><span className="field-label">Start from</span><PaperSearchSelect label="Start from" papers={papers} value={seed} emptyLabel="Your research interests" onChange={reset}/></div>
      <button className="primary" disabled={!!loading} onClick={() => load('related')}><Search size={16}/>{loading === 'related' ? 'Searching…' : 'Find published papers'}</button>
    </div>
    {current && <section className="settings-card"><h2>Connections in your library</h2>
      {connections.map(c => <button className="related" key={c.paper.id} onClick={() => onOpen(c.paper)}><span>{c.paper.title}<small><b className="match">{percent(c.score)} match</b>{c.shared.length ? ` · ${c.shared.join(', ')}` : ''}</small></span><ArrowUpRight size={18}/></button>)}
      {!connections.length && <p>No similar papers in your library yet. Add papers with abstracts to grow this reading path.</p>}</section>}
    <h2 className="results-heading">Explore beyond your library</h2>
    <p className="muted">Searches OpenAlex (a free, public index of research) with this paper's title and keyword tags, then ranks results by how similar their abstracts are to yours. Only the title, tags, and DOI are sent, never your notes. Papers already in your library are hidden. Results are suggestions, not endorsements.</p>
    {current && <div className="tabs discover-tabs" role="tablist" aria-label="Kinds of related work">{TABS.map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} disabled={!!loading && loading !== key} onClick={() => lists[key] ? setTab(key) : load(key)}><Icon size={14}/>{label}{lists[key] && <small> {lists[key].ranked.length}</small>}</button>)}</div>}
    {error && <div className="alert error" role="alert">{error}</div>}
    {loading && <p className="muted">Loading {TABS.find(t => t[0] === loading)[1].toLowerCase()}…</p>}
    {list && !loading && <>
      <p className="muted small discover-summary">{tab === 'cited' ? `${list.total.toLocaleString()} papers cite this one; showing the most-cited ${Math.min(25, list.total)}, closest first.` : tab === 'refs' ? `This paper lists ${list.total} references; closest first.` : `From ${list.source}${list.source === 'Crossref' ? ' (OpenAlex was unavailable, so there are no abstracts to rank by)' : ', closest first'}.`}{list.hidden ? ` ${list.hidden} already in your library ${list.hidden === 1 ? 'is' : 'are'} hidden.` : ''}</p>
      <div className="results">{list.ranked.slice(0, pageN).map(({item, score, shared}) => <div className="result-card" key={item.id}>
        <span className="paper-meta">{[item.venue || 'PUBLISHED WORK', item.year, item.citedBy ? `cited by ${item.citedBy.toLocaleString()}` : ''].filter(Boolean).join(' · ')}</span>
        <h3>{item.title}</h3><p>{item.authors}</p>
        {score > 0.01 && <p className="result-match"><b>{percent(score)} match</b>{shared.length ? ` · ${shared.join(', ')}` : ''}</p>}
        {item.abstract && <details className="result-abstract"><summary>{item.abstract.slice(0, 220)}{item.abstract.length > 220 ? '…' : ''}</summary><p>{item.abstract}</p></details>}
        {cloud && <CommunityRatings list={summaryFor({url: item.url, title: item.title}, summaries)}/>}
        <div className="detail-actions">{safeUrl(item.url) && <a href={safeUrl(item.url)} target="_blank" rel="noreferrer">View source ↗</a>}
          <button onClick={() => onAdd({title: item.title, authors: item.authors, year: item.year, venue: item.venue, url: safeUrl(item.url) || '', abstract: item.abstract, groups: current?.groups || []})}><Plus size={15}/>Add to reading list</button></div>
      </div>)}</div>
      <ShowMore shown={pageN} total={list.ranked.length} hint="Closest matches come first." onMore={morePage}/>
      {!list.ranked.length && <div className="empty">{list.hidden ? 'Everything found is already in your library.' : 'No results found. Try starting from a different paper.'}</div>}
    </>}
  </>;
}
