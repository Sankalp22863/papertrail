import React, {useEffect, useRef, useState} from 'react';
import {X, Pencil, Check, Star} from 'lucide-react';
import {toPoints} from './research';
export function Points({text}){const items=toPoints(text);return items.length?<ul className="points">{items.map((item,i)=><li key={i}>{item}</li>)}</ul>:<p className="muted">No notes yet.</p>}
export function Modal({title,children,onClose,wide=false,dismissBackdrop=true}) {
  const ref=useRef();
  useEffect(()=>{const previous=document.activeElement;const dialog=ref.current;dialog.showModal();return()=>{dialog.close();previous?.focus();};},[]);
  return <dialog ref={ref} aria-label={title} className={wide?'modal wide':'modal'} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(dismissBackdrop&&e.target===ref.current)onClose();}}><div className="modal-head"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20}/></button></div>{children}</dialog>
}

/** A name with a pencil to rename it in place. Enter saves, Escape cancels. */
export function RenameField({label, value, canEdit, onSave, as: Tag = 'h2', maxLength = 60}) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save() {
    const name = draft.trim();
    if (!name) { setError('The name cannot be empty.'); return; }
    if (name === value) { setEditing(false); return; }
    setBusy(true); setError('');
    try { await onSave(name); setEditing(false); } catch (e) { setError(e.message || 'Could not rename.'); } finally { setBusy(false); }
  }
  if (!editing) return <div className="rename-field"><Tag>{value}</Tag>{canEdit && <button type="button" className="icon-button" aria-label={`Rename ${label}`} title="Rename" onClick={() => { setDraft(value); setError(''); setEditing(true); }}><Pencil size={15}/></button>}</div>;
  return <form className="rename-field editing" onSubmit={e => { e.preventDefault(); save(); }}>
    <input aria-label={`New ${label} name`} value={draft} maxLength={maxLength} autoFocus disabled={busy} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(false); } }}/>
    <button type="submit" className="icon-button" aria-label="Save name" disabled={busy}><Check size={16}/></button>
    <button type="button" className="icon-button" aria-label="Cancel renaming" disabled={busy} onClick={() => setEditing(false)}><X size={16}/></button>
    {error && <span className="form-error small" role="alert">{error}</span>}
  </form>;
}

export function Stars({value,size=12}){const full=Math.round(value);return <span className="stars" aria-label={`${value} out of 5 stars`} title={`${value} / 5`}>{[1,2,3,4,5].map(n=><Star key={n} size={size} aria-hidden="true" className={n<=full?'on':''}/>)}</span>}
export function CommunityRatings({list}){if(!list.length)return <p className="community-ratings muted">No community ratings yet.</p>;return <div className="community-ratings"><span className="community-label">community relevance</span>{list.map(r=><span key={r.category} className="community-row"><span className="community-topic">{r.category}</span><Stars value={r.avg}/><b>{r.avg.toFixed(1)}</b><small>({r.ratings} {r.ratings===1?'rating':'ratings'})</small></span>)}</div>}
