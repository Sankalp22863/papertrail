import React, {useEffect, useId, useRef, useState} from 'react';
import {Search, X} from 'lucide-react';
import {paperMatches} from './projects-core';

/**
 * Pick one paper by typing part of its title, authors, venue, year, or topic (partial words, any order).
 * An optional first choice (e.g. "Your research interests") stands for no paper (value '').
 */
export function PaperSearchSelect({papers, value, onChange, label, emptyLabel, placeholder = 'type part of a title, author, venue, or topic…'}) {
  const chosen = papers.find(p => String(p.id) === String(value));
  const [query, setQuery] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const listId = useId(), wrap = useRef(), input = useRef();
  // At most 20 results in the dropdown; typing more narrows it.
  const allMatches = papers.filter(p => paperMatches(p, query)), matches = allMatches.slice(0, 20);
  const options = [...(emptyLabel && !query.trim() ? [{id: '', title: emptyLabel, empty: true}] : []), ...matches];
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!wrap.current?.contains(e.target)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);
  const pick = o => { onChange(String(o.id)); setQuery(''); setOpen(false); input.current?.blur(); };
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && options[active]) { e.preventDefault(); pick(options[active]); }
    else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
  }
  const shown = open ? query : (chosen?.title || emptyLabel || '');
  return <div className="paper-search-select" ref={wrap}>
    <label className="search"><Search size={16}/>
      <input ref={input} role="combobox" aria-label={label} aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        placeholder={open ? placeholder : ''} value={shown}
        onFocus={() => { setOpen(true); setQuery(''); }} onClick={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true); }} onKeyDown={key}/>
      {open && query && <button type="button" className="icon-button" aria-label="Clear search" onMouseDown={e => e.preventDefault()} onClick={() => setQuery('')}><X size={14}/></button>}
    </label>
    {open && <ul id={listId} role="listbox" aria-label={`${label} results`} className="project-menu paper-search-list">
      {options.map((o, i) => <li key={o.id || 'empty'} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={`${i === active ? 'active' : ''} ${String(o.id) === String(value) ? 'chosen' : ''}`}
        onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(o)}>
        <strong>{o.title}</strong>{!o.empty && <small>{[o.authors && o.authors.split(',')[0], o.venue, o.year].filter(Boolean).join(' · ')}</small>}</li>)}
      {!options.length && <li className="muted no-match">No papers match “{query}”.</li>}
      {allMatches.length > matches.length && <li className="muted no-match" role="presentation">Showing the first {matches.length} of {allMatches.length} papers. Keep typing to narrow it down.</li>}
    </ul>}
  </div>;
}
