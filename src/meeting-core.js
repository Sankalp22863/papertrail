// Pure helpers for group meeting times (no network): time zones, next meeting, reminders, calendar files.
// A meeting is stored in the group's own time zone, e.g. "Thursdays 16:00 America/New_York", and shown
// to each reader in theirs. Daylight-saving changes are handled by converting through Intl.

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const REMIND_BEFORE_MIN = 15;

/** Year, month, day, hour, minute, and weekday of an instant, as seen in a time zone. */
export function zonedParts(ts, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short'})
    .formatToParts(new Date(ts)).map(p => [p.type, p.value]));
  return {y: +parts.year, m: +parts.month, d: +parts.day, h: +parts.hour % 24, min: +parts.minute, s: +parts.second, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)};
}
/** The instant (ms) when a time zone's wall clock reads y-m-d h:min. */
export function zonedToUtc(y, m, d, h, min, tz) {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let ts = wall;
  for (let i = 0; i < 3; i++) { // converge across DST jumps
    const p = zonedParts(ts, tz);
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    if (seen === wall) break;
    ts += wall - seen;
  }
  return ts;
}
export const validTimeZone = tz => { try { new Intl.DateTimeFormat('en-US', {timeZone: tz}); return !!tz; } catch { return false; } };
export const localTimeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

/** Check a meeting from the form; returns '' when fine (the database checks it again). */
export function meetingProblem(m) {
  if (!m) return '';
  if (!['weekly', 'once'].includes(m.repeat)) return 'Choose weekly or one-time.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time || '')) return 'Choose a start time.';
  if (m.repeat === 'weekly' && !(Number.isInteger(m.weekday) && m.weekday >= 0 && m.weekday <= 6)) return 'Choose a day of the week.';
  if (m.repeat === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(m.date || '')) return 'Choose a date.';
  if (!validTimeZone(m.tz)) return 'Choose a valid time zone.';
  if (!(Number.isInteger(m.duration) && m.duration >= 15 && m.duration <= 480)) return 'Meetings last 15 minutes to 8 hours.';
  if (m.link && !/^https?:\/\/\S+$/i.test(m.link)) return 'The meeting link must start with http:// or https://.';
  return '';
}

/** Start (ms) of the next meeting that hasn't ended yet, or null (e.g. a one-time meeting in the past). */
export function nextMeeting(m, now = Date.now()) {
  if (!m || meetingProblem(m)) return null;
  const [h, min] = m.time.split(':').map(Number), length = m.duration * 60000;
  if (m.repeat === 'once') {
    const [y, mo, d] = m.date.split('-').map(Number);
    const start = zonedToUtc(y, mo, d, h, min, m.tz);
    return start + length > now ? start : null;
  }
  const today = zonedParts(now, m.tz);
  for (let k = 0; k <= 7; k++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + k));
    if (day.getUTCDay() !== m.weekday) continue;
    const start = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, min, m.tz);
    if (start + length > now) return start;
  }
  return null;
}

/** "in 2 days", "in 3 h 5 min", "in 12 min", "now". */
export function untilText(start, now = Date.now(), duration = 0) {
  const diff = start - now;
  if (diff <= 0) return now < start + duration * 60000 ? 'happening now' : 'ended';
  const mins = Math.round(diff / 60000), hours = Math.floor(mins / 60), days = Math.floor(hours / 24);
  if (days >= 2) return `in ${days} days`;
  if (hours >= 1) return `in ${hours} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
  return `in ${Math.max(1, mins)} min`;
}

/** How the meeting reads for this viewer, in their own time zone. */
export function describeMeeting(m, start, viewerTz = localTimeZone()) {
  if (!m || !start) return '';
  const time = new Date(start).toLocaleTimeString('en-US', {timeZone: viewerTz, hour: 'numeric', minute: '2-digit'});
  if (m.repeat === 'once') return `${new Date(start).toLocaleDateString('en-US', {timeZone: viewerTz, weekday: 'short', month: 'short', day: 'numeric'})} at ${time}`;
  return `${WEEKDAYS[zonedParts(start, viewerTz).weekday]}s at ${time}`;
}

/** Meetings starting within the reminder window (or already running) that haven't been reminded yet. */
export function dueReminders(groups, now, reminded = new Set()) {
  const due = [];
  for (const g of groups) {
    const start = nextMeeting(g.meeting, now);
    if (start == null) continue;
    const key = `${g.id}@${start}`;
    if (start - now <= REMIND_BEFORE_MIN * 60000 && !reminded.has(key)) due.push({group: g, start, key});
  }
  return due;
}

const icsText = s => String(s || '').replace(/[\\;,]/g, c => '\\' + c).replace(/\r?\n/g, '\\n').slice(0, 300);
const pad = n => String(n).padStart(2, '0');
/** A calendar file (iCalendar) with the meeting and a reminder 15 minutes before. */
export function meetingIcs(group, m, start, now = Date.now()) {
  const local = zonedParts(start, m.tz);
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//papertrail//group meeting//EN', 'BEGIN:VEVENT',
    `UID:${group.id}-meeting@papertrail.blog`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=${m.tz}:${local.y}${pad(local.m)}${pad(local.d)}T${pad(local.h)}${pad(local.min)}00`,
    `DURATION:PT${m.duration}M`,
    ...(m.repeat === 'weekly' ? ['RRULE:FREQ=WEEKLY'] : []),
    `SUMMARY:${icsText(`${group.name}: reading group`)}`,
    ...(m.link ? [`URL:${icsText(m.link)}`, `LOCATION:${icsText(m.link)}`] : []),
    `DESCRIPTION:${icsText([m.note, m.link && `Join: ${m.link}`, 'From papertrail.blog'].filter(Boolean).join('\n'))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${group.name} meets in ${REMIND_BEFORE_MIN} minutes`)}`, `TRIGGER:-PT${REMIND_BEFORE_MIN}M`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'];
  return lines.join('\r\n') + '\r\n';
}
