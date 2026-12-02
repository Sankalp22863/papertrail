import test from 'node:test';
import assert from 'node:assert/strict';
import {inviteEmail} from '../supabase/functions/_shared/invite-email.js';

test('invite emails escape names and keep the subject on one line', () => {
  const mail = inviteEmail({inviterName: 'Ada <script>\nBcc: x', kind: 'group', targetName: 'Memory "club" <b>', link: 'https://papertrail.blog/?invite=abc', expiresAt: '2026-12-09T00:00:00Z'});
  assert.equal(mail.subject.includes('\n'), false);
  assert.equal(mail.subject, 'Ada <script> Bcc: x invited you to the group “Memory "club" <b>” on papertrail');
  assert.equal(mail.html.includes('<script>'), false);
  assert.ok(mail.html.includes('Ada &lt;script&gt;'));
  assert.ok(mail.html.includes('&lt;b&gt;'));
  assert.ok(mail.html.includes('href="https://papertrail.blog/?invite=abc"'));
  assert.ok(mail.text.includes('https://papertrail.blog/?invite=abc'));
  assert.ok(mail.text.includes('Wed, 09 Dec 2026'));
});
test('friend and project invites read naturally', () => {
  assert.equal(inviteEmail({inviterName: 'Ada', kind: 'friend', link: 'x'}).subject, 'Ada invited you to papertrail');
  assert.equal(inviteEmail({inviterName: '', kind: 'project', targetName: 'CIM study', link: 'x'}).subject, 'A friend invited you to the project “CIM study” on papertrail');
});
