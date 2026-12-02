import React, {useEffect, useState} from 'react';
import {Clock, CalendarPlus, Video, Bell, X, ChevronDown, ChevronUp} from 'lucide-react';
import {Modal} from './ui';
import {safeUrl} from './research';
import {WEEKDAYS, REMIND_BEFORE_MIN, nextMeeting, untilText, describeMeeting, meetingProblem, meetingIcs, localTimeZone, zonedParts} from './meeting-core';

/** Re-render every 30 s so countdowns stay current. */
export function useNow(every = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
}

/** An analog clock showing a time in the viewer's time zone. */
export function AnalogClock({ts, size = 64, label}) {
  const p = zonedParts(ts, localTimeZone());
  const hour = (p.h % 12 + p.min / 60) * 30, minute = p.min * 6, c = 50;
  const hand = (deg, len, w, cls) => { const r = (deg - 90) * Math.PI / 180; return <line className={cls} x1={c} y1={c} x2={c + len * Math.cos(r)} y2={c + len * Math.sin(r)} strokeWidth={w} strokeLinecap="round"/>; };
  return <svg className="analog-clock" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label || `Clock showing ${new Date(ts).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}`}>
    <circle className="clock-face" cx={c} cy={c} r="46"/>
    {Array.from({length: 12}, (_, i) => { const r = (i * 30 - 90) * Math.PI / 180, inner = i % 3 ? 39 : 35; return <line key={i} className="clock-tick" x1={c + inner * Math.cos(r)} y1={c + inner * Math.sin(r)} x2={c + 42 * Math.cos(r)} y2={c + 42 * Math.sin(r)} strokeWidth={i % 3 ? 2 : 3.5}/>; })}
    {hand(hour, 22, 6, 'clock-hour')}{hand(minute, 33, 4, 'clock-minute')}
    <circle className="clock-pin" cx={c} cy={c} r="4"/>
  </svg>;
}

export function downloadIcs(item, meeting, start) {
  const blob = new Blob([meetingIcs(item, meeting, start)], {type: 'text/calendar'});
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `${item.name.replace(/[^\w\- ]+/g, '').trim() || 'meeting'}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The clock plus "Meets Thursdays at 4:00 PM · in 2 days", Join, and Add to calendar. */
/**
 * The meeting as a dropdown: two lines (when, and how soon) until expanded; expanded, the analog clock with
 * Join, Add to calendar, and Change. It opens by itself within 15 minutes of the start.
 */
export function MeetingSummary({item, meeting, canEdit, onEdit, compact = false}) {
  const now = useNow();
  const start = nextMeeting(meeting, now);
  const soon = start != null && start - now <= REMIND_BEFORE_MIN * 60000;
  const [open, setOpen] = useState(null); // null = automatic (open only when it's about to start)
  if (!meeting || start == null) return canEdit ? <button className="text-button meeting-set" onClick={onEdit}><Clock size={14}/>{meeting ? 'Set the next meeting time' : 'Set a meeting time'}</button> : null;
  const link = safeUrl(meeting.link), expanded = open ?? soon, when = describeMeeting(meeting, start);
  const lines = <><strong>{meeting.repeat === 'weekly' ? 'Meets ' : 'Next meeting '}{when}</strong>
    <small>{untilText(start, now, meeting.duration)} · {meeting.duration} min{meeting.note ? ` · ${meeting.note}` : ''}</small></>;
  return <div className={`meeting-summary ${soon ? 'soon' : ''} ${compact ? 'compact' : ''} ${expanded ? 'open' : 'closed'}`} aria-label="Meeting time">
    {!expanded
      ? <button type="button" className="meeting-toggle" aria-expanded="false" aria-label={`Meeting: ${when}. Show details`} onClick={() => setOpen(true)}><Clock size={15}/><span className="meeting-text">{lines}</span><ChevronDown size={16}/></button>
      : <>
        <AnalogClock ts={start} size={compact ? 44 : 60} label={`Meets at ${when}`}/>
        <div className="meeting-text">{lines}
          <span className="meeting-actions">{link && <a className="button" href={link} target="_blank" rel="noreferrer"><Video size={13}/>Join</a>}
            <button onClick={() => downloadIcs(item, meeting, start)}><CalendarPlus size={13}/>Add to calendar</button>
            {canEdit && <button onClick={onEdit}><Clock size={13}/>Change</button>}</span>
        </div>
        <button type="button" className="icon-button meeting-collapse" aria-expanded="true" aria-label="Hide meeting details" onClick={() => setOpen(false)}><ChevronUp size={16}/></button>
      </>}
  </div>;
}

/** Set or clear a meeting: weekly on a day, or once on a date; time, length, time zone, link, note. */
export function MeetingEditor({title, meeting, onSave, onClose}) {
  const [m, setM] = useState(() => ({repeat: 'weekly', weekday: new Date().getDay(), date: new Date().toISOString().slice(0, 10), time: '16:00', duration: 60, tz: localTimeZone(), link: '', note: '', ...(meeting || {})}));
  const [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const set = (k, v) => setM(x => ({...x, [k]: v}));
  // Browsers list some zones under older names (e.g. Asia/Calcutta), so always offer the saved and local zones too.
  const zones = (() => { let list = []; try { list = Intl.supportedValuesOf('timeZone'); } catch { /* old browser */ } return [...new Set([m.tz, localTimeZone(), ...list])].filter(Boolean).sort(); })();
  async function save(next) {
    setError('');
    if (next) { const problem = meetingProblem(next); if (problem) { setError(problem); return; } }
    setSaving(true);
    try { await onSave(next); onClose(); } catch (e) { setError(e.message || 'Could not save the meeting.'); } finally { setSaving(false); }
  }
  const payload = () => { const {repeat, weekday, date, time, duration, tz, link, note} = m; return repeat === 'weekly' ? {repeat, weekday: Number(weekday), time, duration: Number(duration), tz, link: link.trim(), note: note.trim()} : {repeat, date, time, duration: Number(duration), tz, link: link.trim(), note: note.trim()}; };
  const preview = nextMeeting(payload());
  return <Modal title={title} onClose={() => { if (!saving) onClose(); }}><form className="modal-body meeting-editor" onSubmit={e => { e.preventDefault(); save(payload()); }}>
    <fieldset className="segmented"><legend>Repeats</legend>
      {[['weekly', 'Every week'], ['once', 'One time']].map(([v, l]) => <label key={v} className={m.repeat === v ? 'on' : ''}><input type="radio" name="repeat" value={v} checked={m.repeat === v} onChange={() => set('repeat', v)}/>{l}</label>)}
    </fieldset>
    <div className="meeting-grid">
      {m.repeat === 'weekly'
        ? <label>Day<select aria-label="Day of the week" value={m.weekday} onChange={e => set('weekday', Number(e.target.value))}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
        : <label>Date<input type="date" aria-label="Meeting date" value={m.date} onChange={e => set('date', e.target.value)}/></label>}
      <label>Start<input type="time" aria-label="Start time" value={m.time} onChange={e => set('time', e.target.value)}/></label>
      <label>Length<select aria-label="Meeting length" value={m.duration} onChange={e => set('duration', Number(e.target.value))}>{[15, 30, 45, 60, 90, 120, 180].map(n => <option key={n} value={n}>{n < 60 ? `${n} min` : `${n / 60} h`}</option>)}</select></label>
      <label>Time zone<select aria-label="Time zone" value={m.tz} onChange={e => set('tz', e.target.value)}>{zones.map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select></label>
    </div>
    <label>Meeting link <span className="muted">(optional: Zoom, Meet, Teams…)</span><input aria-label="Meeting link" placeholder="https://meet.google.com/…" value={m.link} onChange={e => set('link', e.target.value)}/></label>
    <label>Note <span className="muted">(optional)</span><input aria-label="Meeting note" maxLength={200} placeholder="e.g. one paper each, 10 min summaries" value={m.note} onChange={e => set('note', e.target.value)}/></label>
    {preview && <div className="meeting-preview"><AnalogClock ts={preview} size={40}/><span>Next: <b>{describeMeeting(payload(), preview)}</b> your time ({untilText(preview)}). Everyone sees it in their own time zone and gets a reminder {REMIND_BEFORE_MIN} minutes before.</span></div>}
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="modal-actions">{meeting && <button type="button" className="danger" disabled={saving} onClick={() => save(null)}>Remove meeting</button>}<button type="button" onClick={onClose} disabled={saving}>Cancel</button><button className="primary" disabled={saving} type="submit"><Clock size={15}/>Save meeting</button></div>
  </form></Modal>;
}

/** Pop-up reminder for meetings starting soon, with an option to turn on desktop notifications. */
export function MeetingReminder({items, onClose, onOpen}) {
  const now = useNow(15000);
  if (!items?.length) return null;
  const canNotify = typeof Notification !== 'undefined' && Notification.permission === 'default';
  return <div className="request-toast meeting-toast" role="status" aria-live="polite" aria-label="Meeting reminder">
    <AnalogClock ts={items[0].start} size={40}/>
    <div>{items.map(({item, meeting, start}) => { const link = safeUrl(meeting.link); return <div key={item.id + start} className="meeting-toast-row">
      <strong>{item.name} {start > now ? untilText(start, now, meeting.duration).replace(/^in /, 'starts in ') : 'is meeting now'}</strong>
      <span className="toast-actions">{link && <a className="button primary" href={link} target="_blank" rel="noreferrer"><Video size={13}/>Join</a>}<button onClick={() => onOpen(item)}>Open {item.kind}</button></span></div>; })}
      {canNotify && <button className="text-button" onClick={() => Notification.requestPermission()}><Bell size={13}/>Also remind me with desktop notifications</button>}
    </div>
    <button className="icon-button" aria-label="Dismiss reminder" onClick={onClose}><X size={15}/></button>
  </div>;
}
