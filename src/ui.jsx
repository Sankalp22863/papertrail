import React, {useEffect, useRef} from 'react';
import {X} from 'lucide-react';
import {toPoints} from './research';
export function Points({text}){const items=toPoints(text);return items.length?<ul className="points">{items.map((item,i)=><li key={i}>{item}</li>)}</ul>:<p className="muted">No notes yet.</p>}
export function Modal({title,children,onClose,wide=false,dismissBackdrop=true}) {
  const ref=useRef();
  useEffect(()=>{const previous=document.activeElement;const dialog=ref.current;dialog.showModal();return()=>{dialog.close();previous?.focus();};},[]);
  return <dialog ref={ref} aria-label={title} className={wide?'modal wide':'modal'} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(dismissBackdrop&&e.target===ref.current)onClose();}}><div className="modal-head"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20}/></button></div>{children}</dialog>
}
