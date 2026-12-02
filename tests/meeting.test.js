import test from 'node:test';
import assert from 'node:assert/strict';
import {zonedToUtc, nextMeeting, meetingProblem, untilText, describeMeeting, dueReminders, meetingIcs} from '../src/meeting-core.js';

const weekly = {repeat: 'weekly', weekday: 4, time: '16:00', tz: 'America/New_York', duration: 60, link: '', note: ''};

test('wall-clock times convert to the right instant, across daylight saving', () => {
  assert.equal(new Date(zonedToUtc(2026, 7, 2, 16, 0, 'America/New_York')).toISOString(), '2026-07-02T20:00:00.000Z'); // EDT
  assert.equal(new Date(zonedToUtc(2026, 12, 3, 16, 0, 'America/New_York')).toISOString(), '2026-12-03T21:00:00.000Z'); // EST
  assert.equal(new Date(zonedToUtc(2026, 12, 3, 9, 30, 'Asia/Kolkata')).toISOString(), '2026-12-03T04:00:00.000Z');
});
test('the next weekly meeting is this week, or next week once it has ended', () => {
  const wed = Date.parse('2026-12-02T15:00:00Z');
  assert.equal(new Date(nextMeeting(weekly, wed)).toISOString(), '2026-12-03T21:00:00.000Z');
  const during = Date.parse('2026-12-03T21:30:00Z'); // still running
  assert.equal(new Date(nextMeeting(weekly, during)).toISOString(), '2026-12-03T21:00:00.000Z');
  const after = Date.parse('2026-12-03T22:01:00Z');
  assert.equal(new Date(nextMeeting(weekly, after)).toISOString(), '2026-12-10T21:00:00.000Z');
  // Crossing the March DST change keeps 16:00 local.
  assert.equal(new Date(nextMeeting(weekly, Date.parse('2027-03-12T00:00:00Z'))).toISOString(), '2027-03-18T20:00:00.000Z');
});
test('one-time meetings disappear after they end', () => {
  const once = {...weekly, repeat: 'once', date: '2026-12-05', weekday: undefined};
  assert.equal(new Date(nextMeeting(once, Date.parse('2026-12-01T00:00:00Z'))).toISOString(), '2026-12-05T21:00:00.000Z');
  assert.equal(nextMeeting(once, Date.parse('2026-12-06T00:00:00Z')), null);
});
test('meeting checks', () => {
  assert.equal(meetingProblem(weekly), '');
  assert.match(meetingProblem({...weekly, time: '25:00'}), /start time/);
  assert.match(meetingProblem({...weekly, tz: 'Mars/Olympus'}), /time zone/);
  assert.match(meetingProblem({...weekly, link: 'javascript:alert(1)'}), /http/);
  assert.match(meetingProblem({...weekly, duration: 5}), /15 minutes/);
});
test('readable text in the viewer\'s own time zone', () => {
  const start = Date.parse('2026-12-03T21:00:00Z');
  assert.equal(describeMeeting(weekly, start, 'America/New_York'), 'Thursdays at 4:00 PM');
  assert.equal(describeMeeting(weekly, start, 'Asia/Kolkata'), 'Fridays at 2:30 AM');
  assert.equal(untilText(start, start - 3 * 86400000), 'in 3 days');
  assert.equal(untilText(start, start - 125 * 60000), 'in 2 h 5 min');
  assert.equal(untilText(start, start - 12 * 60000), 'in 12 min');
  assert.equal(untilText(start, start + 10 * 60000, 60), 'happening now');
});
test('reminders fire once, 15 minutes ahead', () => {
  const start = Date.parse('2026-12-03T21:00:00Z');
  const groups = [{id: 'g1', name: 'Memory club', meeting: weekly}, {id: 'g2', name: 'None', meeting: null}];
  assert.equal(dueReminders(groups, start - 20 * 60000).length, 0);
  const due = dueReminders(groups, start - 10 * 60000);
  assert.deepEqual(due.map(d => d.group.id), ['g1']);
  assert.equal(dueReminders(groups, start - 5 * 60000, new Set([due[0].key])).length, 0);
});
test('calendar file repeats weekly in the group\'s time zone with an alarm', () => {
  const ics = meetingIcs({id: 'g1', name: 'Memory, club'}, {...weekly, link: 'https://meet.example/abc', note: 'Bring\nquestions'}, Date.parse('2026-12-03T21:00:00Z'), Date.parse('2026-12-01T00:00:00Z'));
  assert.match(ics, /DTSTART;TZID=America\/New_York:20261203T160000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY/);
  assert.match(ics, /TRIGGER:-PT15M/);
  assert.match(ics, /SUMMARY:Memory\\, club: reading group/);
  assert.match(ics, /DESCRIPTION:Bring\\nquestions\\nJoin: https:\/\/meet.example\/abc/);
  assert.ok(ics.includes('\r\n'));
});
