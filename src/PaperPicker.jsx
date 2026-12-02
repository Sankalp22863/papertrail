import React, {useState} from 'react';
import {Search} from 'lucide-react';
import {Modal, usePage, ShowMore} from './ui';
import {ShareOptions} from './Groups';
import {paperMatches} from './projects-core';
import {SHARE_ALL, MAX_SHARERS, shareKeys} from './social-core';
import {percent} from './similarity';

/**
 * The one "add papers" pop-up used by projects and groups: search your library (partial words), tick papers to
 * add, and press "Add N papers". Papers already there are greyed out; taking one out happens where it's shown.
 */
export function PaperPicker({title, papers, already, alreadyLabel, removeHint, sharing = false, requireKeys = false, hideSamples = false, similar, similarLabel, extra, busy, onAdd, onClose}) {
  const [adding, setAdding] = useState(() => new Set()), [query, setQuery] = useState(''), [include, setInclude] = useState({...SHARE_ALL});
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const blocked = p => requireKeys && !shareKeys(p).length;
  const shown = papers.filter(p => !(hideSamples && p.sample) && paperMatches(p, query))
    .sort((a, b) => already.has(a.id) - already.has(b.id) || (similar?.get(b.id) || 0) - (similar?.get(a.id) || 0) || String(b.addedAt).localeCompare(String(a.addedAt)));
  const [pageN, morePage] = usePage(query);
  const toggle = id => setAdding(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const parts = [include.pdf && 'PDF', include.notes && 'notes', include.ratings && 'ratings'].filter(Boolean);
  async function add() {
    setSaving(true); setError('');
    try { await onAdd(papers.filter(p => adding.has(p.id)), include); onClose(); }
    catch (e) { setError(e.message || 'Could not add the papers.'); }
    finally { setSaving(false); }
  }
  return <Modal title={title} wide onClose={() => { if (!saving) onClose(); }}><div className="modal-body paper-picker-dialog">
    {sharing && <details className="share-collapsed"><summary>Sharing with each paper: <b>{parts.length ? `summary + ${parts.join(', ')}` : 'summary only'}</b></summary>
      <ShareOptions value={include} onChange={setInclude} note={`Members see your version of each paper you add: the summary always, plus what's ticked. Up to ${MAX_SHARERS} people can add the same paper; papers without an uploaded PDF share the rest.`}/></details>}
    <div className="picker-top"><label className="search picker-search"><Search size={16}/><input aria-label="Search your library" placeholder="search title, authors, venue, topic… (partial words work)" value={query} onChange={e => setQuery(e.target.value)} autoFocus/></label>{extra}</div>
    <ul className="paper-checklist">{shown.slice(0, pageN).map(p => { const inside = already.has(p.id), on = adding.has(p.id), no = !inside && blocked(p), sim = similar?.get(p.id) || 0;
      return <li key={p.id}><label className={inside ? 'picker-row in-project' : no ? 'picker-row in-project' : on ? 'picker-row on' : 'picker-row'}>
        <input type="checkbox" checked={inside || on} disabled={inside || no} onChange={() => toggle(p.id)}/>
        <span><strong>{p.title}</strong><small>{[p.venue, p.year, p.status].filter(Boolean).join(' · ')}{inside ? ` · ${alreadyLabel}` : ''}{no ? ' · add a DOI, arXiv link, or longer title to share it' : ''}</small></span>
        {!inside && !no && sim >= 0.05 && <span className="match-tag" title={similarLabel}>{percent(sim)} match</span>}</label></li>; })}
      {!shown.length && <li className="muted">{query ? `No papers match “${query}”.` : 'Your library has no papers yet.'}</li>}</ul>
    <ShowMore shown={pageN} total={shown.length} hint="Search to find a paper." onMore={morePage}/>
    <p className="muted small">{removeHint}</p>
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="modal-actions"><button onClick={onClose} disabled={saving}>Cancel</button><button className="primary" disabled={busy || saving || !adding.size} onClick={add}>{saving ? 'Adding…' : adding.size ? `Add ${adding.size} ${adding.size === 1 ? 'paper' : 'papers'}` : 'Add papers'}</button></div>
  </div></Modal>;
}
